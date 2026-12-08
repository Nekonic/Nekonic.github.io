---
title: "[보안 사고 분석] Trivy GitHub Actions 공급망 공격 (CVE-2026-33634)"
date: 2026-12-08T20:20:00+09:00
categories: ["[HSKF]블로그/기술문서", "Security", "Incident Report"]
tags: ["incident_report", "supply_chain", "github_actions", "ci_cd", "trivy"]
---

## 사건 요약

| 항목 | 내용 |
| - | - |
| 대상 | Trivy 오픈소스 보안 스캐너 (Aqua Security) |
| 공격 유형 | 공급망 공격 (CI/CD 토큰 탈취 → 릴리스와 Action 태그 변조) |
| 식별 번호 | CVE-2026-33634, GHSA-69fq-xp46-6x23 |
| 심각도 | critical (CWE-506) |
| 최초 침투 | 2026-02-27 |
| 악성 배포 | 2026-03-19, 2026-03-22 |
| 변조 대상 | Trivy v0.69.4, trivy-action 태그 77개 중 76개, setup-trivy 태그 7개 전부, Docker Hub 이미지 0.69.5와 0.69.6 |
| CISA KEV 등재 | 2026-03-26 |

Trivy 메인테이너는 GitHub 보안 권고에서 3월 19일 사고가 2월 말에 시작된 공급망 공격에서 이어졌다고 했다.  
3월 1일 처음 공개한 뒤 자격 증명을 교체했지만 한꺼번에 폐기하지 않았고, 며칠 걸린 교체 기간에 공격자가 유효한 토큰으로 새 비밀값을 빼냈을 수 있다고 했다.

## 타임라인

시각은 모두 UTC다.

| 일시 | 내용 |
| - | - |
| 02-27 00:18 | PR #10252 생성 후 바로 닫힘, CI 실행 |
| 02-27 12:01 | 탈취한 PAT로 비인가 API 활동 시작 |
| 02-27 | trivy-vscode-extension 악성 버전을 OpenVSX 마켓에 배포, 같은 저장소 보안 권고 조작 |
| 02-28 | hackerbot-claw 계정이 취약한 워크플로를 노리는 PR 여러 개 생성, 비밀값 덤프 워크플로 재실행 |
| 03-01 | 악성 VSCode 확장 제거 |
| 03-01 00:14 | 스크립트로 Trivy 릴리스 대량 삭제 |
| 03-01 00:27 | `aquasecurity/trivy` 저장소 이름 변경과 비공개 전환, 같은 이름의 빈 저장소 생성 |
| 03-01 | 메인테이너가 첫 사고 공지, 침해된 자동화 계정 자격 증명 폐기 |
| 03-03 | trivy 저장소 immutable releases 활성화, v0.69.3 릴리스 |
| 03-04 | trivy-action 저장소 immutable releases 활성화 |
| 03-19 ~17:43 | 악성 v0.69.4 태그 푸시, trivy-action과 setup-trivy 태그 변조 시작 |
| 03-19 18:22 | v0.69.4 릴리스 파일 공개 |
| 03-19 22:42 | 침해된 PAT 폐기 |
| 03-20 ~05:40 | trivy-action 노출 종료 |
| 03-21 | GitHub 보안 권고 GHSA-69fq-xp46-6x23 게시 |
| 03-22 | 다른 GitHub 조직의 서비스 계정이 비밀값 덤프 워크플로 실행, aquasec-com 조직 저장소 43개를 `tpcp-docs` 이름으로 공개 전환 |
| 03-22 15:43, 16:34 | Docker Hub에 악성 0.69.5, 0.69.6 태그 푸시 |
| 03-23 01:40 | Docker Hub 악성 태그 전부 삭제 |
| 03-30 | 메인테이너 최종 정리 글과 사과 |

| 대상 | 노출 시작 | 노출 종료 | 노출 시간 |
| - | - | - | - |
| trivy v0.69.4 | 03-19 18:22 | 03-19 ~21:42 | 약 3시간 |
| trivy-action | 03-19 ~17:43 | 03-20 ~05:40 | 약 12시간 |
| setup-trivy | 03-19 ~17:43 | 03-19 ~21:44 | 약 4시간 |
| Docker Hub 0.69.5, 0.69.6 | 03-22 15:43 | 03-23 ~01:40 | 약 10시간 |

## 공격 흐름

1. `pull_request_target` 워크플로를 악용해서 조직, 저장소 비밀값 탈취
2. 탈취한 자격 증명으로 다른 저장소와 다른 조직의 비밀값까지 빼냄
3. 1차 대응 때 자격 증명 교체가 끝나기 전에 같은 토큰으로 접근 유지
4. 릴리스 워크플로를 돌려 악성 v0.69.4 배포, Action 태그를 악성 커밋으로 강제 푸시
5. 따로 유출된 Docker Hub 자격 증명으로 악성 이미지 직접 푸시

### 첫 침투: `pull_request_target`

메인테이너는 PR #10262에서 `apidiff.yaml` 워크플로를 지우면서, 이 워크플로가 `pull_request_target` 과 커스텀 composite action 체크아웃을 써서 이번 보안 사고의 근본 원인이 됐다고 적었다.  
지우기 직전 워크플로에서 트리거와 체크아웃 단계를 옮기면 아래와 같다.

```yaml
on:
  # SECURITY: Using pull_request_target to support fork PRs with write permissions.
  # PR code is checked out but only for static analysis - it is never executed.
  pull_request_target:
    types: [opened, synchronize]
...
      - name: Checkout
        uses: actions/checkout@de0fac2e4500dabe0009e67214ff5f5447ce83dd # v6.0.2
        with:
          ref: refs/pull/${{ github.event.pull_request.number }}/merge

      - name: Set up Go
        uses: ./.github/actions/setup-go
```

이 워크플로는 2025년 10월 7일 PR #9605에서 포크 PR을 지원하려고 `pull_request_target` 으로 바뀌었다.

공격자가 처음 쓴 PR이 무엇인지는 출처마다 다르다.  
메인테이너 타임라인은 PR #10252를 시작으로 적었고, StepSecurity는 hackerbot-claw 계정의 PR #10254가 `.github/actions/setup-go/action.yaml` 에 페이로드를 넣었다고 적었다.  
메인테이너는 최종 정리 글에서 hackerbot-claw의 user agent와 행동 패턴이 다른 이벤트들과 다르다고 했다.

### 두 번째 공격: 끊기지 않은 접근

최종 정리 글에는 3월 19일 활동이 1차 대응 때 본 것과 같은 토큰으로 이뤄졌다고 나와 있다.  
v0.69.4는 아래 순서로 만들어졌다.

1. `actions/checkout` 참조를 가짜 커밋(`70379aad`)으로 바꾸는 커밋(`1885610c`) 푸시, 이 커밋은 오타 도메인에서 악성 Go 소스를 받아옴
2. goreleaser에 `--skip=validate` 를 붙여 바이너리 검증 건너뜀
3. 이 커밋에 `v0.69.4` 태그를 달아 릴리스 파이프라인 실행

악성 v0.69.4는 GHCR, ECR Public, Docker Hub(`0.69.4` 와 `latest`), deb/rpm 패키지, `get.trivy.dev` 로 퍼졌다.  
공격자는 v0.70.0도 내려다가 중간에 막혔다.

### 악성 코드 동작

trivy-action은 `entrypoint.sh` 에, setup-trivy는 `action.yaml` 의 "Setup environment" 단계에 같은 정보 탈취 코드가 들어갔고, 둘 다 진짜 Trivy 스캔보다 먼저 실행된다.

1. `/proc/<pid>/mem` 으로 `Runner.Worker` 프로세스 메모리를 덤프해서 비밀값을 꺼냄
2. SSH 키, AWS/GCP/Azure 자격 증명, Kubernetes 토큰, Docker 설정, `.env`, DB 자격 증명, 암호화폐 지갑이 있는 경로 50개 이상을 훑음
3. 모은 데이터를 AES-256-CBC와 RSA-4096으로 암호화
4. 공격자 서버로 전송
5. 전송이 실패하고 `INPUT_GITHUB_PAT` 이 있으면 피해자 GitHub 계정에 공개 저장소 `tpcp-docs` 를 만들고 릴리스 파일로 올림

Aqua 블로그에 따르면 개발자 PC에서 악성 v0.69.4 바이너리를 실행하면, GitHub Actions 환경이 아닌 걸 확인한 뒤 `~/.config/systemd/user/sysmon.py` 를 만들고 systemd 사용자 유닛으로 등록한다.

```text
C2: scan.aquasecurtiy.org, 45.148.10.212
유출 저장소: 피해자 계정의 tpcp-docs- 로 시작하는 공개 저장소, 릴리스 태그 data-<timestamp>
개발자 PC: ~/.config/systemd/user/sysmon.py
```

## 메인테이너 대응

최종 정리 글에서 메인테이너가 밝힌 조치는 아래와 같다.

| 구분 | 조치 |
| - | - |
| 자격 증명 | 모든 Trivy 저장소의 GitHub 토큰과 배포 채널 레지스트리 토큰 폐기, 기존 접근을 다 끊을 때까지 새 토큰 발급 중지, GitHub Apps와 fine-grained 토큰으로 전환 중 |
| 릴리스 파이프라인 | 취약한 `pull_request_target` 트리거 전부 제거, 파이프라인 린터 추가, Action을 커밋 SHA로 고정 |
| 무결성 | Docker Hub와 GitHub Releases에 immutable releases 적용, git 태그 보호, SLSA provenance 추가 |
| 접근 통제 | 조직 전체에 SSO와 IP 허용 목록 적용, 일부 워크플로 실행 전 승인, 서명 커밋 적용 중 |
| 모니터링 | GitHub와 레지스트리 감사 로그 모니터링, 릴리스 파일 이상 추적 시스템 도입 |

Aqua는 사고 대응 업체 Sygnia와 함께 조사했다.  
trivy-action의 원래 태그(`0.0.1` ~ `0.34.2`)는 지웠고, 공격자의 강제 푸시 때문에 GitHub가 그 태그를 immutable release로 취급해서 같은 이름으로 다시 만들 수 없었다.  
그래서 원래 커밋을 가리키는 `v` 접두사 태그(`v0.0.1` ~ `v0.34.2`)를 새로 만들었고, 권고문 기준으로 `v0.0.10`, `v0.34.1`, `v0.34.2` 는 아직 복구하지 않았다.

### 이용자 권고

| 대상 | 안전한 버전 |
| - | - |
| Trivy 바이너리 | v0.69.2, v0.69.3 |
| trivy-action | v0.35.0 |
| setup-trivy | v0.2.6 |

- 영향받은 파이프라인에서 접근할 수 있던 비밀값은 전부 노출됐다고 치고 바로 교체
- v0.69.4를 어디서든 받거나 실행했는지 확인하고 지우기
- 3월 19~20일 워크플로 실행 로그 확인
- 조직 안에 `tpcp-docs` 저장소가 있는지 확인
- GitHub Actions를 버전 태그가 아니라 전체 커밋 SHA로 고정

trivy-action `0.35.0` 은 immutable releases를 켠 뒤에 나와서 태그 변조를 피했다.  
trivy-action은 2025년 4월 9일 머지된 PR #456부터 setup 단계를 커밋으로 고정했고, 그보다 이전 커밋 SHA로 고정한 경우에는 trivy-action은 안전해도 노출 시간 안에 악성 setup-trivy를 받아 올 수 있었다고 권고문에 나와 있다.

## 미흡했던 점

메인테이너는 최종 정리 글에서 "we did not meet the standard expected from us"라고 사과했고, 아래 4가지를 교훈으로 적었다.

### 1. GitHub Actions 설정을 일관되게 막지 않음

Trivy는 공급망 인프라를 GitHub Actions에 크게 의존했는데, Trivy와 관련 프로젝트에 쓸 수 있는 통제를 다 적용하지 않았다고 했다.

### 2. 권한이 큰 서비스 계정을 조직 전체에서 공유

같은 GitHub 조직에 여러 프로젝트와 팀이 있었고, 권한이 큰 서비스 계정을 범위 제한이나 격리 없이 조직 전체에서 썼다고 했다.

### 3. 비밀값 교체가 너무 길고 복잡함

조직 구조가 복잡해서 비밀값 교체가 오래 걸렸고, 침해된 사용자 하나의 자격 증명을 바꾸는 동안 공격자는 다른 사용자로 남아 있었다고 했다.  
2차 사고 공지(Discussion #10425)에도 "Our containment of the first incident was incomplete."라는 문장이 있다.

### 4. 다른 조직을 놓침

공격은 aquasecurity 조직의 공개 저장소에서 시작했지만, 나중에 그동안 보지 않던 다른 조직에서도 드러났다고 했다.

## 참고 자료

**메인테이너, Aqua Security**

- [GHSA-69fq-xp46-6x23 / CVE-2026-33634 (GitHub 보안 권고)](https://github.com/aquasecurity/trivy/security/advisories/GHSA-69fq-xp46-6x23)
- [Trivy security incident 2026-03-01 (Discussion #10265, 삭제됨)](https://github.com/aquasecurity/trivy/discussions/10265)
- [Trivy Security incident 2026-03-19 (Discussion #10425)](https://github.com/aquasecurity/trivy/discussions/10425)
- [Trivy Security incident 2026-03-19 conclusion (Discussion #10462)](https://github.com/aquasecurity/trivy/discussions/10462)
- [PR #10262: apidiff 워크플로 제거](https://github.com/aquasecurity/trivy/pull/10262)
- [Aqua Security 블로그: Trivy supply chain attack](https://www.aquasec.com/blog/trivy-supply-chain-attack-what-you-need-to-know/)

**CVE, 외부 분석**

- [NVD CVE-2026-33634](https://nvd.nist.gov/vuln/detail/CVE-2026-33634)
- [aquasecurity/trivy-action Issue #541 (StepSecurity)](https://github.com/aquasecurity/trivy-action/issues/541)
- [StepSecurity: hackerbot-claw](https://www.stepsecurity.io/blog/hackerbot-claw-github-actions-exploitation)
