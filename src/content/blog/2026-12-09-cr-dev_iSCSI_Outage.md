---
title: "OpenStack 인스턴스에서 Claude 돌리다가 만난 장애: tgtd 재시작으로 iSCSI 타깃이 사라진 일"
date: 2026-12-09T18:00:00+09:00
categories: ["[HSKF]블로그/기술문서", "Infra"]
tags: ["openstack", "kolla-ansible", "cinder", "iscsi", "tgtd", "troubleshooting"]
---

## 환경

| 구성 | 내용 |
| - | - |
| 배포 | kolla-ansible |
| 스토리지 노드 | Cinder LVM 백엔드 `lvm-1`, VG `ubuntu-vg` thin pool, `target_helper = tgtadm` |
| 컴퓨트 노드 | 물리 RAM 47GiB, 8코어, swap 8GiB |
| 대상 VM | cr-dev, dba.medium (8GB / 4 vCPU), 루트 볼륨 `d3718e89` 100G |
| 컴퓨트 노드의 다른 iSCSI 볼륨 | `bfafd940` 50G (one_prompt_main 루트), `ca396c71` 10G |

## 증상

12월 9일 오후에 cr-dev에서 Claude에 입력이 안 돼서 소프트 리부트를 걸어 봤는데 응답이 없었다.

![Horizon 하드 리부트 확인 창](/assets/images/posts/2026-12-09-cr-dev_iSCSI_Outage/hard-reboot-confirm.png)
*Horizon 하드 리부트 확인 창*

![하드 리부트 후 ExceptionChainer 오류](/assets/images/posts/2026-12-09-cr-dev_iSCSI_Outage/hard-reboot-error.png)
*하드 리부트 후 나온 오류*

하드 리부트를 하니까 인스턴스가 `ERROR` 로 바뀌었고, Horizon에는 `ExceptionChainer` 오류만 떠서 `openstack server show` 로 fault를 봤더니 볼륨 로그아웃에서 실패한 기록이 있었다.

```text
os_brick ... iscsiadm -m node -T iqn...volume-d3718e89... -p <storage-ip>:3260 --logout
exit 32
```

## 점검 결과

- `nc -zv <storage-ip> 3260` 으로 보니 포트는 열려 있었고 리스너는 `tgtd` 였다.
- 스토리지 노드에 LV `volume-d3718e89` 는 그대로 있었고, thin pool도 data 4.4%, meta 12.1%라서 용량 문제는 아니었다.
- 스토리지 노드에서 `tgtadm --op show` 를 돌리니 타깃이 하나도 없었다.
- 컴퓨트 노드의 iSCSI 세션 3개는 전부 `TRANSPORT WAIT / FREE / REOPEN` 상태였다.
- cr-dev 게스트 로그는 직전 부팅 마지막 기록 뒤로 1시간 동안 아무것도 없었다.

tgtd는 타깃 정의를 메모리에만 들고 있어서, 스토리지 노드의 `iscsid` 와 `tgtd` 컨테이너가 재시작되면서 올라가 있던 타깃이 전부 사라졌다.

그래서 tgtd는 3260 포트를 열고 있었지만 로그인할 타깃이 없었고, 컴퓨트 노드 initiator는 `detected conn error (1020)` 을 계속 찍었다.  
cr-dev는 루트 디스크가 응답하지 않으니까 게스트 전체가 멈췄고, 그래서 Claude 입력도 안 됐다.

Nova 하드 리부트는 `destroy → _disconnect_volume → iscsiadm --logout` 순서로 도는데, 타깃이 없으니 로그아웃이 exit 32(`target likely not connected`)로 실패해서 하드 리부트도 `ERROR` 로 끝났다.

## 복구

처음에는 스토리지 노드에서 `tgt-admin --update ALL` 을 돌렸는데, 타깃 설정 파일 `/var/lib/cinder/volumes/volume-*` 이 `cinder_volume` 컨테이너 안에만 있고 `tgtd` 컨테이너에서는 안 보여서 타깃이 계속 0개였다.

그래서 `cinder_volume` 을 재시작했더니 `/var/lib/cinder/volumes/` 에 파일 3개가 새로 생기면서 타깃 3개가 다시 등록됐고, 컴퓨트 노드 세션 3개도 `LOGGED_IN` 으로 돌아왔다.  
그다음 인스턴스 상태를 active로 바꾸고 하드 리부트하니 cr-dev가 정상으로 부팅됐다.

```bash
# 1. 타깃 재등록 (스토리지 노드)
ssh <storage-node> 'sudo docker restart cinder_volume'
ssh <storage-node> 'sudo docker exec tgtd tgtadm --lld iscsi --mode target --op show | grep ^Target'

# 2. 세션 확인 (컴퓨트 노드) — 자동 재로그인, 안 되면 iscsiadm -m node -L all
ssh <compute-node> 'sudo docker exec iscsid iscsiadm -m session -P 1 | grep -E "Target:|Session State"'

# 3. 인스턴스 복구 (컨트롤러 노드, admin)
openstack server set --state active <UUID>
openstack server reboot --hard <UUID>
```

복구 후 게스트 파일시스템을 확인했는데 데이터 손상은 없었다.

| 파티션 | 결과 |
| - | - |
| `vda1` / (ext4) | `clean`, 에러 기록 없음, 사용률 72% |
| `vda16` BOOT | journal recovery 후 clean |
| `vda15` UEFI (FAT) | dirty bit 자동 제거, boot sector 백업 불일치 메시지는 동작 영향 없음 |

## 타임라인

| KST | 대상 | 내용 |
| - | - | - |
| 12/9 15:24:25 | 스토리지 노드 | `iscsid` 컨테이너 재시작 |
| 12/9 15:24:42 | 스토리지 노드 | cinder-backup 마지막 상태 보고, 이후 down |
| 12/9 15:25:01 | cr-dev | 게스트 journal 마지막 기록, 이후 디스크 I/O 정지 |
| 12/9 15:25:27 | 스토리지 노드 | `tgtd` 컨테이너 재시작, 타깃 0개 |
| 12/9 15:25 ~ 16:35 | 컴퓨트 노드 | 세션 3개 `REOPEN`, 재접속 실패 반복 |
| 12/9 16:2x | cr-dev | 소프트 리부트, 응답 없음 |
| 12/9 16:26:08 | cr-dev | 하드 리부트 실패, `ERROR` |
| 12/9 16:35 | 스토리지 노드 | `tgt-admin --update ALL`, 타깃 0개 그대로 |
| 12/9 16:35:56 | 스토리지 노드 | `docker restart cinder_volume`, 타깃 3개 재등록 |
| 12/9 16:39 | 컴퓨트 노드 | 세션 3개 `LOGGED_IN`, `bfafd940` 세션 에러 반복도 멈춤 |
| 12/9 16:39:48 | cr-dev | `server set --state active` 후 하드 리부트 |
| 12/9 16:40 | cr-dev | `ACTIVE`, 루트 FS clean |

## 그 전에 있었던 이상

로그를 보다가 12월 3일~8일 사이에 이번 장애와는 따로 일어난 이상도 나왔다.

| KST | 대상 | 내용 |
| - | - | - |
| 12/3 13:55:52 | cr-dev | 게스트 메모리 부족, `chrome-headless` 메모리 할당 실패 후 2.8GB를 쓰던 `claude` 프로세스 강제 종료, swap 없음 |
| 12/6 18:21:05 | 스토리지 노드 | 노드 부팅 |
| 12/7 22:56:24 | 컴퓨트 노드 / one_prompt_main | `bfafd940` 세션(`connection1:0`)에서 2초 간격으로 `conn error (1020)` 시작. cinder 동작 없음, 원인 미확인. VM이 pause 상태라 영향 없음 |
| 12/8 19:00 ~ 19:07 | 컴퓨트 노드 / cr-dev | 컴퓨트 노드 커널 로그 약 6분 공백. cr-dev에서 soft lockup (CPU#1 130초), clocksource 22초 점프, vda await 2356ms (평소 5.79ms) |

![cr-dev 콘솔 로그의 OOM 기록](/assets/images/posts/2026-12-09-cr-dev_iSCSI_Outage/console-oom.png)
*12월 3일 OOM으로 `claude` 프로세스가 종료된 cr-dev 콘솔 로그, 맨 아래 줄*

### 컴퓨트 노드 메모리

12월 9일 17:04 기준으로 컴퓨트 노드 메모리를 봤다.

| 항목 | 값 |
| - | - |
| 물리 RAM | 48,203MB (47GiB) |
| placement MEMORY_MB used | 60,928MB (allocation_ratio 1.5) |
| ACTIVE+PAUSED VM 합계 | 59,392MB |
| swap 사용 | 7.3GiB / 8GiB |
| VCPU | 30 할당 / 8코어 (ratio 4.0) |

VM은 cr-slot 1~4 네 대(dba.small 2GB), cr-platform(m1.large), cr-dev, one_prompt_main, aps-mission-bot, 꺼져 있는 m1.tiny 세 대가 올라가 있었다.  
할당량이 물리 메모리를 약 11GB 넘었고 swap도 거의 다 쓰이고 있었다.  
확실하지는 않지만, 12월 8일 컴퓨트 노드가 멈췄을 때도 메모리가 모자랐을 수도 있다.

## 운영 메모

- 스토리지 노드에서 tgtd가 재시작되면 바로 `docker restart cinder_volume` 을 해야 타깃이 다시 등록된다. 노드를 재부팅하거나 kolla-ansible deploy, reconfigure를 돌린 뒤에도 똑같다.
- 타깃이 있는지는 `ssh <storage-node> 'sudo docker exec tgtd tgtadm --lld iscsi --mode target --op show | grep ^Target'` 로 본다.
- 세션 이상 징후는 컴퓨트 노드 `journalctl -k` 에 `connectionN:0: detected conn error (1020)` 이 반복해서 찍히는 걸로 본다.

## 미확인 사항

- 12/9 스토리지 노드 `iscsid`, `tgtd` 컨테이너 재시작 주체
  - `RestartCount=0` → 크래시로 Docker가 자동 재시작하지 않음
  - 스토리지 노드는 12/6 부팅 이후 재부팅 없음
  - 직접 재시작한 적은 없어서, 아마 kolla-ansible이 재시작했을 수도 있음
- 12/6 스토리지 노드 재부팅 경위
- 12/7 22:56 `bfafd940` 세션만 끊긴 원인
- cinder-backup `down` (12/9 15:24 이후)
- `ca396c71` 볼륨을 쓰는 VM
