---
title: "[보안 사고 분석] 니케 PC 런처 공급망 공격"
date: 2026-12-08T20:00:00+09:00
categories: ["[HSKF]블로그/기술문서", "Security", "Incident Report"]
tags: ["incident_report", "supply_chain", "cdn", "malware", "nikke"]
---

## 사건 요약

| 항목 | 내용 |
| - | - |
| 대상 | 승리의 여신: 니케 Windows PC 런처 (서비스 레벨 인피니트) |
| 공격 유형 | 공급망 공격 (공식 CDN 스크립트 변조) |
| 변조 시점 | 2026-09-27 15:41~15:42 (KST) |
| 악성코드 배포 시작 | 2026-10-30 03:52 (KST, 공지 기준) |
| 운영사 인지 | 2026-11-04 00:00경 (KST) |
| 변조 파일 | 런처가 내려받는 공식 CDN 스크립트 4개 |
| 점검 대상 | 9월 27일 15:41 이후 PC 런처를 한 번이라도 실행한 이용자 |
| 모바일 버전 | 영향 없음 |

런처를 켜면 같이 뜨는 새 소식과 공지 화면은, 런처에 들어 있는 TBS Browser라는 내장 브라우저가 CDN에서 스크립트를 받아서 그린다.  
공격자는 그 스크립트에 코드를 넣었고, 런처를 켠 PC에 원격 제어 에이전트가 깔렸다.

## 타임라인

| 일시 (KST) | 내용 |
| - | - |
| 09-27 10:59 | 일부 게임 서비스에 쓰이던 `insightjs.com` 도메인을 제3자가 탈취 |
| 09-27 15:41~15:42 | 런처가 내려받는 공식 CDN 스크립트 4개 변조, 특정 도메인으로 연결되는 코드 삽입 |
| 10-30 03:52 | 변조된 스크립트를 통해 이용자 PC에 악성 프로그램 배포 시작 |
| 11-04 00:00경 | 런처 스크립트 이상 확인, 조사 착수 |
| 11-04 02:04~02:23 | 비정상 스크립트 3개 교체 (1차 대응) |
| 11-04 12:09 | 나머지 1개 관련 CDN 캐시 갱신 완료, 이후 CDN 노드에 순차 반영 (2차 대응) |
| 11-05 08:00 | 공식 PC 클라이언트에 악성 프로그램 자동 검사와 제거 기능 추가 |
| 11-05 | 사과문, 후속 조치 안내, 수동 점검 방법 공지 |
| 11-11 | 제거 팝업 다국어 지원, 비공식 복구 도구 주의 공지 |
| 11-12 20:30경 | 3단계 보안 업데이트 (리소스 출처와 무결성 검증, 내장 브라우저 통신 제한) |
| 11-25 | PC 복구 비용 별도 지원 공지 |
| 11-26 20:30경 | 보안 검사 도구 추가, 권한 세분화, 내장 브라우저 실행 환경 분리 |

## 공격 흐름

| 저장소 | 내용 |
| - | - |
| [WormW/nikke_malware_analysis](https://github.com/WormW/nikke_malware_analysis) | 변조 파일과 페이로드 분석, YARA 룰, Suricata 룰, IOC |
| [MotherSphere/NIKKE-Launcher-Check](https://github.com/MotherSphere/NIKKE-Launcher-Check) | GMT 기준 타임라인, 감염 확인 도구 ([gist 분석 글](https://gist.github.com/MotherSphere/d6c049a09ba8ac3085c51ee9df24a4e5)) |
| [whykusanagi/nikke_malware](https://github.com/whykusanagi/nikke_malware) | 감염 PC 1대 분석, PowerShell 확인 스크립트, YARA 룰, Sigma 룰 |

1. `insightjs.com` 재등록
2. CDN 스크립트 4개에 로더 삽입
3. 런처를 켜면 `l.js` 호출
4. `insight.bundle` 다운로드
5. 에이전트 실행
6. 크롬에 DLL 설치

변조된 파일은 아래 4개고, 모두 레벨 인피니트 CDN(`playerinfinite.com`)에 있었다.

```text
sg-gpts.playerinfinite.com/comm/assets/lib/aegis-fix.min.js
na-webassets.playerinfinite.com/comm/assets/lib/vue-bucket.min.js
na-webassets.playerinfinite.com/comm/nikke_launcher/assets/images.7fec4c32.js
na-webassets.playerinfinite.com/comm/nikke_launcher/assets/FeedList.feb647c9.js
```

WormW 분석에 따르면 삽입된 로더는 709바이트짜리 함수 하나였고, 접속할 URL은 `Uint32Array` 숫자 10개에 나눠서 넣었다.  
`.org` 는 `String.fromCharCode(111,114,103)` 로 만들었다.  
로더는 `<script>` 태그를 만들어 `l.js` 를 불러오고, 로딩이 끝나면 그 태그를 지운다.

WormW 분석에 따르면 `l.js` 는 런처에 원래 있는 파일 다운로드 기능인 `Srv_DownloadFile` 을 불러서 페이로드를 받았다.  
11월 12일 공지의 1단계 조치에도 이번 사고에서 악용된 기능의 접근 권한을 회수했다는 내용이 있다.

### 에이전트

내려받은 `insight.bundle` 은 205,135바이트짜리 LuaJIT 바이트코드고, 런처 폴더의 `Launcher\log\tinyget\` 에 `.log` 확장자로 저장된다.  
WormW 분석 기준으로 명령은 19개였다.

| 명령 | 기능 |
| - | - |
| `exec` | 명령 실행 (대화형 셸 포함) |
| `ls`, `cd`, `cat` | 파일 탐색 |
| `download`, `file_chunk` | 파일 가져가기 |
| `creds`, `keyscan`, `browserscan`, `wallet_files` | 저장된 로그인 정보, 키, 브라우저 정보, 지갑 파일 수집 |
| `screens` | 화면 캡처 |
| `sysinfo`, `host_facts`, `whoami` | 시스템 정보와 권한 정보 수집 |
| `chrome_install`, `chrome_uninstall`, `chrome_cleanup`, `chrome_scan` | 크롬 DLL 설치, 삭제, 확인 |
| `payload_cleanup` | 흔적 삭제 |

whykusanagi는 악성코드가 훑는 설정 파일과 키 경로 264개를 정리했는데, 여기에는 클라우드 키, GitHub 토큰, SSH 키 같은 개발자 자격 증명이 들어 있다.  
공지의 계정 보호 조치에도 비밀번호 변경과 함께 API 키와 액세스 토큰을 폐기하고 새로 발급하라는 항목이 있다.

### 크롬 DLL

`chrome_install` 은 아래 경로에 DLL을 만들고 현재 사용자 레지스트리(HKCU)에 COM 클래스로 등록한다.  
크롬은 켜질 때마다 이 DLL을 불러오기 때문에 런처를 꺼도 DLL이 다시 올라온다.  
같은 CLSID가 HKLM에도 있는데, 그쪽은 Windows 정상 파일인 `wpc.dll` 을 가리킨다.  
공지에서도 위에서 지정한 경로의 레지스트리 항목만 삭제하라고 따로 적어 놨다.

```text
%LOCALAPPDATA%\Google\Chrome\User Data\PlatformExperienceHelper\<64자리 16진수>\platform_experience_helper.dll
HKEY_CURRENT_USER\Software\Classes\CLSID\{E77CC89B-7401-4C04-8CED-149DB35ADD04}
```

이 DLL은 크롬에서 웹 페이지에 입력한 비밀번호를 읽고, 지갑 확장 프로그램 28개의 비밀번호와 복구 구문, 개인 키를 가져간다.  
DLL은 PC마다 피해자 ID와 토큰을 넣어서 만들어지기 때문에 해시가 PC마다 다르고, 공지에서도 해시 대신 파일 이름과 폴더 조건으로 찾게 안내했다.

## 변조 경로

MotherSphere 분석에는 `insightjs.com` 인증서가 2019년 8월부터 2022년 7월까지 발급된 기록이 있고, 도메인이 만료된 뒤 9월 27일에 다시 등록됐다고 나와 있다.

운영사는 11월 5일 공지에서 런처 파일이 어떤 경로로 변조됐는지 확인하려고 CDN을 포함한 네트워크 보안 환경을 점검하고 있다고 했고, 11월 26일 공지까지 그 결과는 올라오지 않았다.  
11월 12일 공지에는 공식 파일 저장소의 작업 기록을 전수 조사해서 유해 파일이 남아 있지 않은 걸 확인했다는 내용만 있다.  
WormW도 CDN 자격 증명 유출, CI/CD 침해, 권한 설정 실수, 상위 계정 탈취를 가능성으로만 적어 두고 확인되지 않았다고 했다.

## 운영사 대응

11월 12일 공지에서 운영사가 조치를 1~3단계로 나눠서 설명했다.

| 단계 | 일시 | 조치 |
| - | - | - |
| 1단계 | 11-04 | 변조 파일 교체와 CDN 캐시 갱신, 악용된 기능의 접근 권한 회수, 공식 파일 저장소 작업 기록 전수 조사 |
| 2단계 | 11-05, 11-11 | 공식 클라이언트 자동 검사와 제거 기능, 수동 점검 방법 공지, 제거 팝업 다국어 지원 |
| 3단계 | 11-12 | 리소스 출처와 무결성 검증 강화, 인증서 검증 강화, 추가로 내려받는 스크립트의 실행 권한 제한, 내장 브라우저의 불필요한 통신 차단 |
| 추가 | 11-26 | 보안 검사 도구, 실행 권한 세분화, 내장 브라우저 업데이트와 실행 환경 분리, 로그인 정보 보호, 파일 무결성 점검 |

3단계 업데이트 뒤로 런처에서 새 소식과 공지 기능이 빠졌고, 공지에는 보안성을 충분히 검증한 뒤 다시 넣을지 검토한다고 나와 있다.

### 피해 지원

- **11월 5일**: 모든 이용자에게 게임 내 보상, 금전적 2차 피해는 고객센터로 접수
- **11월 25일**: 9월 27일~11월 5일 사이 PC 런처를 쓴 이용자 대상 별도 지원, 기프트카드로 지급
  - Windows 재설치 (필요성과 적정성이 확인된 경우)
  - 백업이나 재설치에 쓴 저장 장치 구입
  - 보안 소프트웨어 신규 구입
  - 전문 점검이나 악성 프로그램 제거 서비스 이용

## 미흡했던 점

### 1. 공지보다 이른 실행 기록

공지에는 배포 시작이 10월 30일 03:52로 나와 있는데, MotherSphere와 WormW에는 10월 23일에 에이전트가 실행된 기록이 올라와 있다.

### 2. 이용자가 직접 한 점검

whykusanagi 분석에는 처음 이 사건을 찾은 사람이 리그 오브 레전드의 안티치트 Vanguard가 악성 DLL을 막아서 게임이 실행되지 않는 걸 보고 알아챘다고 나와 있다.

## 참고 자료

**니케 한국 공식 공지**

- [PC 런처 보안 사고에 대해 사과드립니다. (11-05)](https://www.nikke-kr.com/newsdetail.html?content_id=7068a8e1ad7faa49fcabc66ad34406487ee5)
- [PC 런처 보안 사고 및 후속 조치 안내 (11-05)](https://www.nikke-kr.com/newsdetail.html?content_id=fcf136efa5257a4851aa172a8e6a8c21c1bc)
- [PC 런처 보안 관련 수동 점검 방법 안내 (11-05)](https://www.nikke-kr.com/newsdetail.html?content_id=f5414952a34ada4ab0aa5b3a14eb51c3d62c)
- [PC 런처 보안 사고 추가 안내 및 보안 유의사항 (11-11)](https://www.nikke-kr.com/newsdetail.html?content_id=faf6f177a44d2a422da9c25a999bc20aa8d6)
- [11월 12일 PC 런처 보안 업데이트 안내 (11-12)](https://www.nikke-kr.com/newsdetail.html?content_id=a59473c6a00dfa405ca8279a8bb7e0d2f3e9)
- [11월 25일 PC 런처 보안 강화 업데이트 및 후속 조치 안내 (11-25)](https://www.nikke-kr.com/newsdetail.html?content_id=f56ce6e5a98f8a4575aa6b9a4dc7b716116f)
- [11월 26일 PC 런처 업데이트 안내 (11-26)](https://www.nikke-kr.com/newsdetail.html?content_id=b4330a04aaf89a4f85a8163ad3bdd3b3d6a4)

**GitHub 분석**

- [WormW/nikke_malware_analysis](https://github.com/WormW/nikke_malware_analysis)
- [MotherSphere/NIKKE-Launcher-Check](https://github.com/MotherSphere/NIKKE-Launcher-Check)
- [MotherSphere - NIKKE PC launcher compromise (gist)](https://gist.github.com/MotherSphere/d6c049a09ba8ac3085c51ee9df24a4e5)
- [whykusanagi/nikke_malware](https://github.com/whykusanagi/nikke_malware)
