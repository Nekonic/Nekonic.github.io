---
title: "fuzzer 와 fuzzing"
date: 2026-11-27
categories: ["[HSKF]블로그/기술문서"]
---

# Fuzzer와 Fuzzing

## 1. Fuzzing이란

Fuzzing은 프로그램에 자동으로 만든 입력을 엄청 많이 넣어 보면서, 프로그램이 죽거나 멈추는지 지켜보는 테스트 방법이다.  
단위 테스트가 사람이 정해 둔 입력으로 기능이 잘 되는지 확인하는 거라면, fuzzing은 생각지도 못한 입력에서 터지는 버그를 찾는 쪽이다.

주로 잡히는 건 메모리 오류, 산술 오류, NULL 역참조, 무한 루프 같은 버그다.  
그래서 파서, 미디어 코덱, 네트워크 프로토콜, OS 커널처럼 믿을 수 없는 입력을 받아서 처리하는 코드에 많이 쓴다.

### 1.1 용어

| 용어 | 뜻 |
| - | - |
| Fuzz Target | fuzzer가 만든 바이트를 받아 테스트할 코드를 호출하는 함수. harness라고도 부름 |
| Seed | 처음 넣는 입력. PNG 파서라면 정상 PNG 파일 |
| Corpus | seed를 포함해 fuzzer가 모아 둔 입력 묶음 |
| Fuzzer | 입력을 변형하고 target을 실행하는 도구 |
| Coverage | 입력이 실행한 코드 범위 |

### 1.2 동작 방식

![Coverage-guided fuzzing](https://fuchsia.dev/static/fuchsia-src/images/fuzzing/coverage-guided.png)
*출처: [Fuzz testing | Fuchsia](https://fuchsia.dev/fuchsia-src/contribute/testing/fuzz_testing)*

Fuzzer는 corpus에서 입력을 하나 골라서, 비트를 뒤집거나 바이트를 끼워 넣는 식으로 조금 바꾼 다음 target을 실행한다.  
이때 새 coverage를 만든 입력은 corpus에 추가하고, 크래시를 낸 입력은 따로 저장해 둔다.

## 2. Fuzzing의 종류

### 2.1 입력을 만드는 방식

Mutation-based는 이미 있는 입력을 조금씩 바꿔서 새 입력을 만드는 방식이라, 입력 형식을 몰라도 된다.  
Generation-based는 문법이나 스펙을 보고 입력을 처음부터 만든다.  
형식 모델을 직접 만들어야 해서 손이 더 가지만, 모델만 정확하면 형식 검사가 깐깐한 파서도 통과할 수 있다.

### 2.2 내부 정보를 얼마나 쓰는지

Black-box는 입력을 넣고 크래시가 나는지만 본다.  
Grey-box는 instrumentation으로 coverage를 모아서 다음에 어떤 입력을 고를지 정하는 데 쓰는데, 흔히 말하는 coverage-guided fuzzing이 여기에 들어간다.  
White-box는 분기 조건을 수식으로 바꾸고 SMT solver로 풀어서, 그 분기를 통과하는 입력을 직접 계산한다. 대신 경로가 많아지면 계산량이 폭발한다.

grey-box와 black-box는 분기 조건이 여러 겹인 경우에 차이가 크다.  
Black-box는 모든 조건을 한 번에 우연히 맞춰야 안쪽 코드까지 들어갈 수 있다.  
Grey-box는 조건 하나라도 통과한 입력을 corpus에 남겨 두고, 그 입력에서 출발해서 다음 조건을 노리면 된다.

### 2.3 Instrumentation 방식

Coverage를 얻으려면 프로그램이 어디를 실행했는지 기록하는 코드를 넣어야 하는데, 넣는 방법은 크게 세 가지다.

| 방식 | 동작 | 특징 | 예 |
| - | - | - | - |
| Compile-time | 컴파일할 때 분기마다 기록 코드 삽입 | 소스 필요 | AFL++ `afl-cc`, libFuzzer `-fsanitize=fuzzer` |
| DBI (Dynamic Binary Instrumentation) | 실행 중인 바이너리에 기록 코드 삽입 | 소스 불필요, compile-time보다 느림 | TinyInst, Frida |
| Emulation | QEMU, Unicorn 위에서 바이너리를 실행하며 coverage 기록 | 다른 아키텍처용 바이너리도 실행 가능 | QEMU, Unicorn |

## 3. Sanitizer

Fuzzer는 크래시나 timeout이 나야 버그로 판단한다.  
문제는 힙 버퍼를 몇 바이트 넘겨 써도, 넘친 영역이 이미 매핑된 메모리라면 옆 데이터만 덮어쓰고 크래시는 안 난다는 거다.  
이러면 fuzzer는 버그를 그냥 지나치게 되는데, sanitizer는 이런 버그를 실행 중에 잡아 준다.

ASan은 버퍼 오버플로와 use-after-free를 잡고, 잡자마자 프로세스를 종료한다.  
자동으로 붙지는 않아서 libFuzzer는 `-fsanitize=fuzzer,address`, AFL++는 `AFL_USE_ASAN=1`로 켜 줘야 한다.

UBSan은 부호 있는 정수 오버플로나 정렬되지 않은 포인터 같은 미정의 동작을 잡는다.  
그런데 기본 설정에서는 리포트만 남기고 계속 실행하기 때문에, `-fno-sanitize-recover`를 줘야 fuzzer가 크래시로 잡는다.

MSan은 초기화되지 않은 값이 분기나 주소 계산에 쓰이는 걸 잡는다.  
대신 의존 라이브러리까지 전부 instrumentation을 넣어서 빌드해야 한다.

## 4. Fuzzer 비교

| | AFL++ | libFuzzer | Jackalope | Fuzzilli |
|---|---|---|---|---|
| 소스 필요 | 선택 (바이너리 모드는 불필요) | 필요 | 불필요 | 필요 (엔진 빌드) |
| Instrumentation | compile-time, QEMU, Frida, Unicorn | compile-time | TinyInst (DBI) | compile-time |
| 실행 방식 | forkserver, persistent | in-process | 프로세스 재실행, target 함수 지정 시 persistent | 프로세스 재사용 |
| 입력 생성 | mutation-based, custom mutator로 grammar-based | mutation-based | mutation-based, grammar-based | FuzzIL 단위 mutation |
| 주 용도 | 프로그램, libFuzzer harness | 라이브러리 함수 | 소스 없는 바이너리 | JavaScript 엔진 |
| 플랫폼 | Linux, macOS (제한) | Linux, macOS, Windows (ASan 필수) | Windows, macOS, Linux, Android | Linux, macOS, Windows |

### 4.1 AFL++

AFL을 fork해서 이어 가는 프로젝트로, `afl-cc`로 compile-time instrumentation을 넣고 forkserver 방식으로 실행한다.  
`main()` 직전까지 간 프로세스를 하나 띄워 두고 입력마다 `fork()`로 복제하기 때문에, 매번 `execve()`로 새로 띄우는 것보다 빠르다.

Persistent 모드는 소스에 `__AFL_LOOP(N)` 루프를 넣어서 프로세스 하나로 입력 N개를 처리하고, 그 다음에 프로세스를 새로 띄운다.  
소스가 없으면 QEMU, Frida, Unicorn 모드로 바이너리를 그대로 fuzzing할 수 있다.

### 4.2 libFuzzer

LLVM에 들어 있는 in-process fuzzer라서, fuzzer와 target이 같은 프로세스 안에서 돈다.  
Fuzzer가 `LLVMFuzzerTestOneInput()`을 계속 호출하는 구조이기 때문에, target이 전역 상태를 바꿔 버리면 다음 입력에도 영향이 간다.

### 4.3 Jackalope

Project Zero가 만든 fuzzer인데, 소스가 없는 바이너리를 fuzzing할 때 쓴다.  
Coverage는 TinyInst로 얻고, target 함수를 지정하면 persistent 모드로 그 함수만 반복해서 실행한다.  
여러 머신에 나눠서 돌릴 수도 있는데, 서버가 corpus, 크래시, coverage를 모아서 각 머신에 다시 나눠 준다.

### 4.4 Fuzzilli

이것도 Project Zero가 만든 fuzzer인데, JavaScript 엔진 전용이다.  
JavaScript 코드를 문법 단위로 바꾸면 문법은 맞아도 실행하다 예외를 던지는 코드가 많이 나와서, 정작 JIT 컴파일러까지 가지를 못한다.  
그래서 Fuzzilli는 FuzzIL이라는 중간 언어로 된 프로그램을 변형한 다음, 그걸 JavaScript로 바꿔서 엔진에 넣는다.  
이 방식으로 V8, JavaScriptCore, SpiderMonkey 같은 엔진의 JIT 최적화 버그를 찾는다.

## 참고 자료

- [Fuzz testing | Fuchsia](https://fuchsia.dev/fuchsia-src/contribute/testing/fuzz_testing)
- [google/fuzzing](https://github.com/google/fuzzing)
- [google/sanitizers](https://github.com/google/sanitizers)
- [google/AFL](https://github.com/google/AFL)
- [AFLplusplus/AFLplusplus](https://github.com/AFLplusplus/AFLplusplus)
- [libFuzzer – LLVM Documentation](https://llvm.org/docs/LibFuzzer.html)
- [googleprojectzero/Jackalope](https://github.com/googleprojectzero/Jackalope)
- [googleprojectzero/TinyInst](https://github.com/googleprojectzero/TinyInst)
- [googleprojectzero/fuzzilli](https://github.com/googleprojectzero/fuzzilli)
