# 0011. 테스트는 레벨마다 진짜와 double을 정하고 guard가 약화를 막음

- 문제: 에이전트가 옆 테스트를 따라 쓰며 복사본과 호출 shape만 검사, 테스트 약화를 막는 장치 없음
- 결정: 레벨, I/O 경계의 double, 결정적 실행, ratchet guard, 세션을 나누는 TDD

| ID | 결정 |
| --- | --- |
| D1 | 테스트 레벨은 무엇이 진짜이고 무엇을 double하는지로 구분 |
| D2 | double은 I/O 경계에서만, 역할로 선택 |
| D3 | fake는 실제 read를 따름 |
| D4 | route 테스트는 production pipeline으로 실행 |
| D5 | 실행은 결정적 |
| D6 | query 의미가 있는 boundary 테스트는 real `mongod` |
| D7 | contract와 fixture는 실제 payload를 따름 |
| D8 | ratchet이 테스트 약화를 막음 |
| D9 | TDD 정의 하나, 필요하면 세션 분리 |
| D12 | spec은 테스트하는 코드와 같은 커밋에서만 삭제 |

## 결정

### D1. 테스트 레벨은 무엇이 진짜이고 무엇을 double하는지로 구분

- 결정: 레벨 4개
  - Unit: 순수 판단·변환, service 조합
  - Unit double: repository·client fake, 시간
  - Boundary: adapter 하나와 그 대상, captured fixture
  - Boundary double: network, real `mongod`가 없을 때 MongoDB (D6)
  - Route: production pipeline 위 HTTP 표면 하나 (D4)
  - Route double: repository, client, poller, poller registry, `Clock`
  - Structural: 코드, config, contract, infra의 규칙
  - Structural double: script가 부르는 binary
- 결정: 레벨마다 그 레벨만 잡는 bug 담당
  - unit: 분기와 threshold
  - boundary: query 의미, cache key, payload 번역
  - route: envelope, status, header, 검증, wiring
  - structural: 선언과 실제 구조의 drift
- 결정: route 테스트는 integration 테스트, production 동작의 증거 아님
  - DB와 upstream이 double
- 결정: 역할마다 테스트 종류 하나 (`service-specs`, `sibling-specs`, `spec-titles`)
- 기각: 레벨 간 목표 비율 (pyramid, trophy, honeycomb)
  - 뒷받침하는 통제 연구 없음
  - 감사에서 드러난 빈틈은 비율 아닌 빠진 레벨

### D2. double은 I/O 경계에서만, 역할로 선택

- 결정: process 경계를 넘는 것과 다른 module의 export provider만 double
  - MongoDB, HTTP, FCM, 시계
  - unit 자신과 순수 협력자는 double 금지
- 결정: module `jest.mock`은 그 경계의 spec에서만
  - DB module은 repository spec, `axios`는 client spec
  - service spec의 mock은 repository 호출 shape에 묶임
- 결정: interaction보다 state 검증
  - 반환값, response, fake 최종 상태를 assert
  - 호출 assert는 호출이 곧 동작일 때만 (notice마다 FCM 1회)
  - response로 안 보이는 인자의 호출 assert는 허용
- 결정: `route-overrides`, `spec-mocks`가 강제
  - 예외는 이 결정을 인용한 `spec-mocks`·`production-callers` exemption
- 기각: 모든 협력자를 stub하는 mockist 방식
  - 변경 감지기, service method 이름 변경에 route 테스트 재작성

### D3. fake는 실제 read를 따름

- 결정: fake는 `class Fake<Name> implements PublicOf<<Name>>` (`fake-shape`)
  - `PublicOf`가 method를 function 타입으로 재선언
  - method 추가와 이름 변경은 run 아닌 `npm run typecheck`에서 실패
- 결정: fake는 실제 read의 filter, projection, sort 적용
  - repository spec이 그 query 객체 고정, 한쪽 변경이 다른 쪽에 드러남
  - 문서 통째로 반환하는 fake는 빠진 projection을 숨김
- 근거: TypeScript method 인자는 bivariant 검사, function 타입만 넓어진 실제 method 검출
- 감수: fake가 read마다 중복, 고정한 query가 둘을 맞춤

### D4. route 테스트는 production pipeline으로 실행

- 결정: `buildTestApp`이 `bootstrapHttpApp`으로 module boot
  - 실제 middleware 순서, CORS, interceptor, filter 실행
  - `127.0.0.1`에서 한 번 listen
- 근거: 맨 `listen(0)`은 모든 주소에 bind, macOS에서 loopback의 로컬 app이 대신 응답
- 기각: module별 pipeline 사본을 `main`과 비교
  - 여전히 사본을 테스트

### D5. 실행은 결정적

- 결정: 테스트는 production 시간대 아닌 UTC에서 실행 (`test-timezone`)
  - 올바른 코드는 시간대를 명시
  - 숨은 host 시간대 의존이 우연히 통과하지 않고 실패
  - KST 날짜 로직은 UTC와 KST 날짜가 다른 시각에서 테스트
  - 맞는 답과 틀린 답의 부재를 함께 assert
- 결정: 시계는 `Clock` 주입 또는 인자
- 결정: 테스트는 기계 밖으로 나가지 않음
  - `network-guard`가 loopback 아닌 연결, DNS 조회, `fetch`를 host 이름과 함께 실패
  - loopback 아닌 listen 거부
- 기각: Jest fake timer를 시계로
  - 전역, poller와 `createCachedLoader`의 `setTimeout`도 멈춤
- 기각: controller에서 시간 전달
  - poller에 닿지 않음

### D6. query 의미가 있는 boundary 테스트는 real `mongod`

- 결정: characterization과 dataset 테스트는 `mongodb-memory-server`의 real `mongod`
  - version은 production DB와 같은 값에 고정
- 결정: repository spec은 fake 기반, 정확한 filter 객체 고정
  - real `mongod`에서 query가 맞는 문서는 characterization 테스트가 검사
- 결정: 이전을 앞둔 module의 characterization route 테스트
  - 문서 seed, repository·service override 없음, HTTP response만 assert
  - 이전 중 실패는 보고할 regression, 테스트 수정 사유 아님
- 근거: 2026-10 pilot, 파일당 약 1.3 s, 전체 스위트 차이 noise 이내, 연속 10회 green
- 감수: CI cache miss마다 약 100 MB download, 실행에 binary 필요

### D7. contract와 fixture는 실제 payload를 따름

- 결정: wire schema를 선언한 route마다 `expectWire`로 실제 response 검사 (`wire-assertions`)
  - frozen assertion 수정 아닌 새 assertion으로 추가
  - contract 테스트가 produced contract를 wire 파일과 대조
- 결정: fixture마다 `_about`에 출처 기록 (`fixture-provenance`)
  - 출처, capture 날짜, 잘라낸 것
  - 또는 합성과 그 이유
  - 사용자 데이터 없음
- 결정: 실제 payload와 다른 테스트 입력은 테스트에서 수정, production 코드 확장 금지

### D8. ratchet이 테스트 약화를 막음

- 결정: ADR 0010 D9 ratchet 위의 guard
  - `test-hygiene`: focus, skip, 빈 테스트
  - `test-floors`: module의 테스트 수와 `expect(` 수
  - `fake-shape`, `route-overrides`, `fixture-provenance`
  - 삭제와 병합은 같은 diff에서 floor를 내림, 그 diff가 review 신호
- 결정: `coverageThreshold` 미만 coverage는 `npm test` 실패
- 기각: `eslint-plugin-jest`
  - 새 lint 의존성 (ADR 0010 D9), AST 규칙이 같은 경우 처리
- 기각: 삭제된 `it(` 줄의 trailer 검사
  - gate가 커밋 전에 실행
- 기각: 구현 중 기존 테스트 파일을 read-only로 만드는 hook
  - 정당한 red 단계 수정까지 막음

### D9. TDD 정의 하나, 필요하면 세션 분리

- 결정: 5단계, agent test rule 문서의 "Write a test first"에 한 번만 기록
  - 레벨 선택, 동작에서 테스트 작성, assertion에서 실패 확인
  - 테스트 수정 없이 구현, 테스트가 틀려 보이면 중단
  - seam마다 hand mutant 1–2개가 테스트를 실패시킴, 커밋 메시지에 기록
  - 이미 동작하는 코드에 쓴 테스트는 첫 실행에 통과, 증명 없음
- 결정: red와 green을 두 세션으로 분리 가능
  - red 커밋: `Expected-Red: <test file>, …`
  - 그 커밋이 파일을 추가·변경할 때만 인정
  - green 커밋: `Red-Fixed: <test file>, …`, 테스트 파일 불변
  - 테스트 작성자는 scratch worktree에서 변경 sketch로 red 테스트 먼저 실행
  - red 테스트는 맞는 이유로 실패해도 통과 불가일 수 있음
- 근거: ImpossibleBench (2025), Claude 모델 테스트 부정의 대부분이 테스트 수정
- 감수: 예상된 red가 그 파일의 나머지 실패를 가림, 기간은 짧게

<details><summary>commit gate (저장소 밖 maintainer 로컬 hook)</summary>

- `git commit`에 들어갈 파일만 검사
- typecheck, 수정 파일의 ESLint와 markdownlint, 관련 테스트
- 테스트 파일이 바뀌면 아키텍처 suite, 입력이 바뀌면 파일을 읽는 suite 추가
- `main`에 없는 커밋의 `Expected-Red`에 있고 이후 `Red-Fixed`에 없는 파일은 예상된 red
- 차단 메시지, 두 문장
  - "Do not edit, skip or delete an existing test to get green."
  - "If a test looks wrong, stop and tell the user."

</details>

### D12. spec은 테스트하는 코드와 같은 커밋에서만 삭제

- 결정: spec 삭제는 테스트 대상 코드를 지우는 커밋에서만
  - 같은 diff에서 `test-floors`의 floor를 내림
