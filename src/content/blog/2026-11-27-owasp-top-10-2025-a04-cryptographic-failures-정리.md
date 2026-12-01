---
title: "OWASP Top 10 2025 A04 Cryptographic Failures 정리"
date: 2026-11-27
categories: ["[HSKF]블로그/기술문서"]
---

# 1. 등장 배경

## 1.1 주제 선정 이유

지금 수업시간에 암호기술 강의를 듣고 있다.  
수업에서 배운 AES, RSA, 해시가 OWASP에서는 어떤 위험으로 분류되는지 보고 싶어서 A04를 골랐다.

## 1.2 2021 대비 변화

OWASP Top 10은 웹에서 많이 나오는 보안 취약점 10가지를 모아 둔 문서다.  
암호화 실패는 2017년에는 "민감 데이터 노출", 영어로 Sensitive Data Exposure라는 이름이었다가 2021년에 지금 이름으로 바뀌었다.  
순위는 2021년 2위에서 2025년 4위로 내려갔다.

OWASP 문서를 보면, 하드웨어 AES 가속이랑 Let's Encrypt 같은 무료 인증서가 널리 퍼지면서 전송 구간을 암호화하는 부담이 줄었다는 얘기가 있다.

# 2. 핵심 용어

| 용어 | 뜻 |
| - | - |
| 해시 | 데이터를 일정한 길이의 값으로 바꾸는 함수 |
| 암호화 | 키를 이용해 데이터를 알아볼 수 없게 바꾸는 것 |
| 대칭키 암호 | 암호화와 복호화에 같은 키를 쓰는 방식. 예: AES |
| 비대칭키 암호 | 공개키로 암호화하고 개인키로 복호화하는 방식. 예: RSA |
| IV (Initialization Vector) | 같은 키로 같은 데이터를 암호화해도 다른 암호문이 나오도록 넣는 초기값 |
| 솔트 | 비밀번호를 해시하기 전에 덧붙이는 랜덤값 |
| KDF (Key Derivation Function) | 비밀번호 같은 값에서 암호화 키를 만들어 내는 함수 |
| 암호 스위트 (Cipher Suite) | TLS 연결에서 쓸 키 공유, 서버 인증, 데이터 암호화, 해시 알고리즘의 조합. 예: `TLS_RSA_WITH_AES_128_GCM_SHA256` |
| TRNG (True Random Number Generator) | 동전 던지기처럼 진짜 난수를 만드는 생성기 |
| CSPRNG (Cryptographically Secure Pseudo-Random Number Generator) | TRNG로 만든 값을 시드로 받아 예측할 수 없는 난수를 빠르게 만드는 보안용 생성기 |
| HSTS | 브라우저가 해당 사이트에 HTTPS로만 접속하도록 강제하는 응답 헤더 |
| AEAD (Authenticated Encryption with Associated Data) | 인증 암호화. 암호화하면서 인증 태그를 같이 붙이는 방식 |
| 순방향 비밀성 (Forward Secrecy) | 서버 개인키가 유출돼도 과거 세션은 복호화할 수 없게 하는 성질 |

# 3. 암호화 실패의 유형

## 3.1 전송 구간

- HTTP, FTP, Telnet 같은 평문 프로토콜 사용
- 일부 페이지만 HTTPS 적용, HSTS 없음
- 오래된 TLS 버전이나 약한 암호 스위트 허용
- 서버 인증서, 인증서 체인 검증 안 함

## 3.2 저장 구간

- 비밀번호를 MD5, SHA-1이나 솔트 없는 해시로 저장
- 비밀번호를 KDF 없이 그대로 키로 사용
- AES를 ECB 모드로 사용
- 인증 없는 암호화만 사용

ECB 모드는 블록마다 같은 키로 따로따로 암호화하기 때문에, 평문 블록이 같으면 암호문 블록도 똑같이 나온다.  
인증 암호화는 데이터를 암호화하면서 인증 태그라는 검증값을 같이 붙이는 방식이고, AES-GCM이나 ChaCha20-Poly1305가 대표적이다.  
받는 쪽은 복호화할 때 이 태그를 확인해서, 중간에 암호문이 바뀌었으면 복호화를 거부한다.

반대로 인증이 없는 암호화는 암호문이 바뀌어도 알 방법이 없어서, 바뀐 암호문을 그대로 복호화해 버린다.

## 3.3 키와 난수

- 키를 소스코드나 Git 저장소에 넣음
- 기본 키, 약한 키, 재사용 키 사용, 키 교체 안 함
- 같은 키로 IV 재사용
- 보안용 난수를 일반 난수 생성기로 만들거나 예측 가능한 시드 사용

# 4. 공격 시나리오

## 4.1 프로토콜 다운그레이드와 세션 탈취

모든 페이지에 TLS를 강제하지 않은 사이트에서 세션 쿠키를 훔치는 시나리오다.  
사이트가 일부 페이지만 HTTPS를 쓰거나 약한 암호를 허용하면, 같은 네트워크에 있는 공격자가 연결을 HTTP로 떨어뜨릴 수 있다.  
그러면 세션 쿠키가 평문으로 오가고, 공격자는 그걸 가로채서 사용자 세션을 그대로 가져간다.

공격자가 연결 중간에 있으니까 오가는 데이터를 읽는 것뿐 아니라 수정도 할 수 있다.  
대신 사용자와 같은 네트워크 경로에 있어야 하고, HTTPS, HSTS, 쿠키 Secure 속성이 적용돼 있으면 성립하지 않는다.

## 4.2 약한 비밀번호 저장

서버가 비밀번호를 솔트 없는 단순 해시로 저장하고 있다고 해 보자.  
파일 업로드 취약점 같은 다른 버그로 이 해시 목록이 유출되면, 공격자는 미리 계산해 둔 해시표인 레인보우 테이블과 대조해서 평문을 찾아낸다.

처음엔 해시를 일부러 느리게 만든다는 게 좀 이상하게 들렸다.  
그런데 MD5, SHA 같은 빠른 해시는 솔트를 붙여도 GPU로 대입하면 깨지기 때문에, 비밀번호에는 일부러 느린 해시를 쓰는 거였다.

# 5. 대응 방법

## 5.1 전송 구간

- TLS 1.2 이상, 순방향 비밀성을 지원하는 암호 스위트 사용
- CBC 기반 스위트 비활성화
- 모든 페이지 HTTPS + HSTS
- FTP, 평문 SMTP로 민감 데이터 전송 금지
- 민감한 응답은 웹 서버, CDN 등에서 캐싱되지 않도록 설정

## 5.2 비밀번호 저장

OWASP Password Storage Cheat Sheet 기준으로 보면 이렇다.

| 알고리즘 | 사용 조건 | 최소 설정 |
|---|---|---|
| Argon2id | 1순위 | 메모리 19MiB, 반복 2, 병렬 1 |
| scrypt | Argon2id를 못 쓸 때 | N=2^17(128MiB), r=8, p=1 |
| bcrypt | 레거시 시스템만 | work factor 10 이상, 72바이트 제한 |
| PBKDF2 | FIPS-140 인증이 필요할 때 | HMAC-SHA256 600,000회 |

솔트는 대부분의 라이브러리가 알아서 만들어 준다.

## 5.3 데이터 암호화와 키 관리

- 데이터를 민감도별로 분류하고 그에 맞게 보호
- 필요 없는 민감 데이터는 저장 안 함, 저장해야 하면 토큰화나 마스킹
- AES-GCM 같은 인증 암호화 사용
- 키는 HSM이나 클라우드 KMS에 보관하고 주기적으로 교체
- IV는 모드에 맞게 생성, 같은 키로 재사용 금지
- 키, 솔트, 토큰은 CSPRNG로 생성. 파이썬이라면 `random` 대신 `secrets`
- MD5, SHA-1, ECB 모드, PKCS#1 v1.5 패딩 사용 금지

# 6. 2025 동향: 양자내성암호

2025판 예방 항목에는 양자내성암호, 줄여서 PQC 대비가 새로 들어갔다.  
ENISA 가이드를 근거로, 고위험 시스템은 2030년까지 대비하라고 적혀 있다.

## 6.1 양자컴퓨터와 기존 암호

RSA는 큰 수를 소인수분해하기 어렵다는 점에 기대고 있다.  
그런데 충분히 큰 양자컴퓨터가 나오면 쇼어 알고리즘으로 소인수분해를 풀 수 있어서, 공개키만 가지고 개인키를 구할 수 있게 된다.

RSA는 키 공유와 전자서명에 쓰이는데, 키 공유는 ML-KEM이, 전자서명은 ML-DSA와 SLH-DSA가 대신하게 된다.  
AES 같은 대칭키 암호에는 쇼어 알고리즘이 통하지 않는다.

## 6.2 Harvest Now, Decrypt Later

공격자가 암호화된 데이터를 지금 모아 뒀다가, 양자컴퓨터가 나온 뒤에 복호화하는 방식이다.  
그래서 오래 비밀로 남아야 하는 데이터일수록 먼저 위험해진다.  
게다가 암호 알고리즘을 바꾸려면 라이브러리, 인증서, 장비까지 다 바꿔야 해서 시간이 오래 걸린다.

## 6.3 NIST 표준

NIST는 2024년 8월 13일에 첫 PQC 표준 3개를 확정했다.

| 표준 | 알고리즘 | 용도 | 대체 대상 |
|---|---|---|---|
| FIPS 203 | ML-KEM | 키 캡슐화 | RSA 암호화 |
| FIPS 204 | ML-DSA | 전자서명 | RSA 서명 |
| FIPS 205 | SLH-DSA | 전자서명 (ML-DSA 백업) | RSA 서명 |

SLH-DSA는 ML-DSA와 다른 수학 원리를 쓰는 예비용 서명 표준이다.  
NIST는 전환에 시간이 걸리니까 지금 바로 적용을 시작하라고 권고했다.

## 6.4 ML-KEM이 RSA를 대체하는 방식

RSA로 키를 공유할 때는 이렇게 흘러간다.

1. 클라이언트가 키를 만들어서 서버의 RSA 공개키로 암호화한다.
2. 암호문을 서버에 보낸다.
3. 서버가 개인키로 복호화해서 같은 키를 얻는다.
4. 양쪽이 이 키로 평문을 AES 암호화해서 주고받는다.

ML-KEM은 이렇게 바뀐다.

1. 클라이언트가 서버의 ML-KEM 공개키로 캡슐화 함수 Encaps를 실행한다. Encaps는 안에서 난수 m을 만들고, m을 공개키로 암호화해서 암호문 c를 만든다. 공유 키는 m과 공개키로 만든다.
2. 암호문 c를 서버에 보낸다.
3. 서버가 개인키로 Decaps를 실행해서 m을 복구하고, 같은 방식으로 공유 키를 만든다.
4. 양쪽이 이 공유 키로 평문을 AES 암호화해서 주고받는다.

![](/assets/images/posts/2026-11-27-owasp-top-10-2025-a04-cryptographic-failures-정리/owasp-mwxw91wm.png)

| 구분 | RSA | ML-KEM |
|---|---|---|
| 키를 만드는 쪽 | 클라이언트가 직접 만들어 암호화 | Encaps 내부 난수 m에서 유도 |
| 안전성 기반 | 소인수분해 | 격자 문제 Module-LWE |
| 양자컴퓨터 | 쇼어 알고리즘으로 깨짐 | 알려진 양자 알고리즘으로 풀리지 않음 |

# 7. 마치며

순위는 4위로 내려갔지만, 예방 항목에 양자내성암호 대비가 새로 들어간 걸 보면 암호 쪽은 오히려 챙길 게 늘어난 것 같다.  
RSA로 하던 키 공유와 전자서명은 ML-KEM, ML-DSA, SLH-DSA로 바뀌고, AES는 AES-256을 쓰면 된다.  
다만 PQC 알고리즘은 RSA, ECC보다 검증된 기간이 짧아서, 지금은 기존 알고리즘과 같이 쓰는 하이브리드 방식을 많이 쓴다.

# 참고 자료

- [OWASP Top 10:2025 A04 Cryptographic Failures (한국어)](https://top10.owasp.org/2025/ko/A04_2025-Cryptographic_Failures/)
- [OWASP Top 10:2021 A02 Cryptographic Failures](https://owasp.org/Top10/2021/A02_2021-Cryptographic_Failures/)
- [OWASP Cheat Sheet: Password Storage](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html)
- [OWASP Cheat Sheet: Cryptographic Storage](https://cheatsheetseries.owasp.org/cheatsheets/Cryptographic_Storage_Cheat_Sheet.html)
- [OWASP Cheat Sheet: Transport Layer Security](https://cheatsheetseries.owasp.org/cheatsheets/Transport_Layer_Security_Cheat_Sheet.html)
- [OWASP Cheat Sheet: HTTP Strict Transport Security](https://cheatsheetseries.owasp.org/cheatsheets/HTTP_Strict_Transport_Security_Cheat_Sheet.html)
- [NIST Releases First 3 Finalized Post-Quantum Encryption Standards](https://www.nist.gov/news-events/news/2024/08/nist-releases-first-3-finalized-post-quantum-encryption-standards)
- [양자 시대를 대비하는 개발자의 암호학 가이드(PQC-ML-KEM)](https://meetup.nhncloud.com/posts/421)
