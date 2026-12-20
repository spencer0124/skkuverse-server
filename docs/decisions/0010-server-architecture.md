# 0010. 모든 module은 한 구조, ESLint와 아키텍처 테스트가 강제

- 문제: NestJS 이전 뒤 같은 일을 여러 방식으로 처리, 옆 파일을 따라 쓴 코드가 계속 어긋남
- 결정: 모든 module이 `building` module의 구조를 따름, 어긴 코드는 lint와 테스트에서 실패

| ID | 결정 |
| --- | --- |
| D1 | Controller → Service → Repository 계층과 순수 파일 |
| D2 | 데이터 접근은 flow마다 typed repository 하나 |
| D3 | 폴더마다 역할 파일 하나, 두 번째는 sub-module |
| D4 | 파일 이름은 닫힌 역할 suffix 목록 |
| D5 | 검증은 zod |
| D6 | handler는 값을 반환 |
| D7 | rate limit과 인증은 controller 옆에 선언한 middleware |
| D8 | config는 `infra`의 `config`에서만 읽음 |
| D9 | lint와 아키텍처 테스트가 강제, ratchet 적용 |
| D11 | 테스트는 소스 옆 |
| D12 | 구조 이전은 guardrail 먼저, 단계마다 PR 하나 |
| D13 | 저장소 경계의 shape는 writer가 정의 |
| D14 | module마다 형식을 검사하는 아키텍처 문서 하나 |

## 결정

### D1. Controller → Service → Repository 계층과 순수 파일

- 결정: 계층마다 역할 하나 (DDD-lite)
  - controller: HTTP를 service 호출 하나로 연결
  - service: use case 조합
  - repository: typed collection 위의 이름 붙은 query
  - client: 외부 호출과 payload 번역
  - upstream 원본 shape는 client 파일 밖으로 나가지 않음
  - 판단은 `.rules`, 변환은 `.mapper`, Mongo 구성은 `.query`
  - 여러 module이 쓰는 외부 호출은 `infra`에 resource 이름으로 (`fcm`)
- 결정: field 조합에 담긴 상태는 순수 함수로 typed status 도출
  - 저장 문서는 그대로 (`DeliveryStatus`)
- 결정: module 안 개념 하나에 이름 하나, wire field 이름은 불변
- 결정: 의존 방향
  - 순수 코드는 호출 측 interface 타입의 인자로 I/O 수신 (`LiveEtaDeps`)
  - Nest class는 구체 class 주입
  - `abstract class` token은 실제 구현이 2개인 역할만
  - interface와 string·Symbol token 조합 금지
  - module cycle은 두 쪽을 조합하는 코드를 옮겨 해소
  - 의존 역전, `forwardRef` 금지
- 결정: 1:1 위임 service 금지
  - 예외: 다른 feature가 읽는 module의 door service
  - door는 repository로 그대로 전달 가능, D9가 `.service` import만 허용
  - module 안 flow는 door 대신 repository 주입
- 기각: service class 없는 functional core
  - 에이전트가 따라 하는 Nest 관례와 충돌, poller는 DI 필요
- 기각: 1:1 위임 service 유지
  - 에이전트가 건너뛰는 boilerplate
- 기각: 완전한 tactical DDD (entity, aggregate, domain event)
  - Böckeler (2025-08): 에이전트가 DDD 의식을 과잉 생성, aggregate 처리 미숙
  - SWE-Bench Pro (2025): 변경당 파일 수 증가가 성공률 저하
- 기각: repository·client마다 interface와 구현 쌍
  - 구현이 각 1개, Nest가 interface를 지워 token과 `@Inject()` 필요
  - 테스트는 `overrideProvider(...).useValue(...)`로 구체 class 대체
  - 두 번째 구현이 생길 때 interface 추출 (Fowler, InterfaceImplementationPair)

### D2. 데이터 접근은 flow마다 typed repository 하나

- 결정: collection이 아닌 flow마다 repository 하나
  - repository는 자기 query가 쓰는 collection을 엶
  - 여러 repository가 한 collection 공유 가능
  - collection의 문서 타입은 module root `.document`에 한 번
  - flow 하나만 읽는 projection은 그 flow 폴더
- 결정: Mongo 문법은 repository와 `.query`에만
  - filter, pipeline, update, projection, `$facet` 해석 포함
  - repository는 데이터 반환, response 반환 금지
  - repository read는 `maxTimeMS` 또는 `createCachedLoader`로 제한
- 결정: 외부가 쓴 데이터는 관대하게 읽음
  - 쓰는 field만 projection, 모르는 field 무시
  - repository에서 zod parse
  - 잘못된 문서는 버리고 log, 요청은 성공
- 결정: 버린 `bus_overrides` 문서는 문서마다 시간당 1회 오류 보고
  - `BusScheduleDroppedOverrideError`
  - override가 빠지면 운영자가 닫은 날에 정기 시간표 노출
  - 버린 pattern은 log만, 그 날은 미운행 표시
- 결정: notice read는 parse 없이 보정한 타입 (`articleNo`는 int)
  - hot path, cache 없음, 요청마다 zod 미적용
  - crawler 소유 notice 타입은 단독 `.document` 파일
  - push 기록은 `NoticesDispatchRepository`로만
- 근거: native driver와 Mongoose 모두 없는 filter key를 compile 때 거부 못함
- 기각: import 제한을 둔 query 함수
  - 테스트 seam 2개, D1과 불일치
- 기각: Mongoose
  - hot path의 `lean()`이 casting과 검증 생략
  - 시작 시 다른 서비스 소유 collection에 `createIndex`·`createCollection`
  - filter·`$set` 타입이 native `Collection<T>`가 거부하는 값 허용 (`tsc` 확인)

### D3. 폴더마다 역할 파일 하나, 두 번째는 sub-module

- 결정: 폴더에 역할마다 파일 하나, 이름은 폴더의 module
  - 이미 있는 역할의 두 번째 파일이 필요한 flow는 크기와 무관하게 sub-module
  - sub-module을 둔 module root에는 flow 없음
  - root는 module 파일(URL prefix, limiter, export)과 공유 코드만
  - 의존은 child → parent, parent의 child import 금지
  - `AppModule`이 route 순서대로 모든 sub-module 등록
- 결정: 폴더를 한눈에 보는 일은 editor 몫
  - commit한 VS Code 설정이 spec, rules, mapper 등을 역할 파일 아래 접음
  - split root는 key 하나로 공유 파일을 module 파일 아래 접음
  - 파일은 실제 위치 유지, git·review·에이전트는 실제 tree를 봄
- 근거: 2026-10 `src/` 커밋 177개, 커밋당 폴더 layer 3.26, slice 2.57, 채택 구조 2.43
- 기각: flow prefix를 붙인 flat 폴더
  - 섞임 검사 불가, prefix는 선택 사항
- 기각: 진입점과 데이터 원천이 따로인 sub-feature만 sub-module
  - 판단이 필요해 테스트 불가
- 기각: module 안 역할·tier 하위 폴더
  - building 커밋당 폴더: 역할 하위 폴더 3.89, flat 1.68
  - angular.dev: 코드 종류별 하위 폴더 금지
- 기각: parent가 child를 import (Nest CLI 기본)
  - child가 parent 공유 provider를 주입하면 cycle
- 기각: split root 공유 파일을 하위 폴더(`core/`, `_shared/`)로
  - import 경로 79–94개 변경, 폴더 규칙에 폴더 이름 예외 필요
- 기각: 전체 layer 폴더, sub-module 없는 slice 폴더
  - slice 간 숨은 import 유지

### D4. 파일 이름은 닫힌 역할 suffix 목록

- 결정: `src/` 파일마다 아키텍처 테스트의 닫힌 목록 `ROLES`에서 suffix 하나
  - `infra` 파일은 감싼 resource 이름
  - perimeter 구현은 구현한 port 이름 (ADR 0023 D4)
  - `.util`은 `shared`에서만
- 결정: method 동사는 선언한 반환 타입과의 계약
  - `find*`는 하나 또는 `null`, `list*`는 collection
  - repository에 `get*` 금지
- 결정: brand는 코드가 의존하는 불변식만
  - brand마다 선언 폴더 `.rules`에 minter 하나
  - 진입점은 minter 조합만, cast 금지
  - 다른 시스템 소유 ID는 그 시스템의 불변식만, 지어낸 업무 규칙 금지
  - 보여줄 대상 선택은 유효한 id 위의 filter
- 결정: `.service`는 Nest provider가 아니어도 됨
  - 한 flow의 use case 조합, 가변 상태 보유, deps 객체로 I/O 수신
  - poller가 `onModuleInit`에서 생성 (`BusEtaLiveService`)
- 결정: `.rules`는 판단·계산, `.mapper`는 변환, `.query`는 Mongo 구성
  - DB가 필요한 규칙은 판단은 `.rules`, Mongo 형태는 `.query`로 분리
- 근거: 산문 규칙만 둔 한 Python 코드베이스에서 `get_*` method 약 1/5이 계약 위반
- 기각: id마다 공유 zod schema를 minter로
  - predicate는 zod로 합성 가능, 역방향 불가
- 기각: zod `.brand<>()`
  - schema library에 묶인 두 번째 nominal 타입
- 기각: `.types`에 predicate
  - `.types`에 runtime 코드 금지
- 기각: value-object class
  - 문서, JSON, Mongo `_id`가 plain 값, 경계마다 wrap·unwrap

### D5. 검증은 zod

- 결정: 요청 입력은 `ZodValidationPipe`
  - pipe가 던질 `AppError` code를 받음, 공개 error code·message 유지
- 결정: commit된 config 파일은 모든 issue와 함께 boot 실패
  - `parseConfigFile`로 import 시 parse (`config-files`)
  - 다른 provider가 필요한 검사는 Nest가 그 provider를 만들 때
- 결정: 저장소를 떠난 runtime data는 dataset (ADR 0013)
  - push에서 검증, 읽을 때 parse, boot 실패 없음
- 결정: 운영자가 편집한 content는 읽을 때 item마다 soft fail
  - 잘못된 festival layer set은 빼고 base map 제공 (`storedLayerSets`)
  - boot 실패는 행사 하나의 오타로 모든 route 중단
  - soft fail이 필요한 commit 파일은 이 결정을 인용한 `config-files` exemption
- 결정: 외부가 쓴 DB 데이터는 D2
- 기각: class-validator (Nest 문서 기본)
  - class 기반, plain JSON·DB 문서에 맞지 않음
  - 검증 방식 2개 공존

### D6. handler는 값을 반환

- 결정: 전역 `ResponseInterceptor`가 `{ meta: { lang }, data }` 작성
  - 공유 cache가 저장할 response(`public`, `s-maxage`)는 `meta.lang` 생략
  - 추가 `meta`는 `withMeta()`, header는 `@CacheControl()`
  - ETag와 304는 `EtagInterceptor`
- 결정: `@Res()`는 attachment stream과 `/health`만
  - `/health` probe는 status code만 읽음
- 결정: handler는 `@Lang()`으로 언어 수신, `req.lang as SupportedLang` 금지
  - cast가 `undefined`를 숨김
  - decorator는 middleware 미실행 시 throw (ESLint `boundaries/lang`)
- 결정: CORS가 304 포함 모든 response에 `ETag` 노출
- 근거: 공유 cache는 `Accept-Language` 없이 key 생성 (`public-cache-lang`)

### D7. rate limit과 인증은 controller 옆에 선언한 middleware

- 결정: 둘 다 middleware, 판단은 perimeter port 뒤 (ADR 0023)
  - middleware class는 공개 binding
  - 인증 middleware가 `REQUEST_AUTHENTICATOR`에 질의
  - 인증 middleware가 limiter 전에 `req.principal` 설정
  - limiter는 `RATE_LIMIT_POLICY`가 class마다 준 handler에 요청 전달
- 결정: URL prefix를 소유한 module이 `configure()`에서 limiter를 한 번 bind
  - 같은 prefix의 sub-module은 bind 없음
  - 정책은 process당 class마다 handler 하나, 두 번 bind하면 요청을 두 번 셈
  - `rate-limit-coverage`가 모든 controller path 검사
- 근거: guard는 middleware 뒤에 실행, limiter가 principal로 key 생성 가능

### D8. config는 `infra`의 `config`에서만 읽음

- 결정: 모든 module이 `infra`의 `config`에서 config 읽음
  - 필수 목록은 부수 효과 없는 파일 하나
  - `config`와 Nest bootstrap이 같은 목록 검사 (ADR 0004)

### D9. lint와 아키텍처 테스트가 강제, ratchet 적용

- 결정: 규칙은 ESLint block과 Jest 아키텍처 테스트, 정확한 규칙은 그 코드
- 결정: 다른 feature의 runtime import는 `.module`, `.service` 파일만
  - `import type`은 허용, 타입은 지워지고 runtime 경계는 Nest DI
- 결정: `sub-modules`는 ESLint 아닌 테스트
  - flat config는 block마다 rule option을 대체
  - 한 block의 예외가 feature 경계까지 풂
- 결정: spec 밖 `require()`, `import()`, 폴더 이름 뒤 `..` 금지
  - 모든 경계가 import 선언의 경로를 쓰인 그대로 비교
  - 예외 하나: perimeter overlay 진입점 `require` (ADR 0023 D4)
  - `eslint-syntax`가 `src/`의 유일한 `require`로 고정
- 결정: `src/` 전체에 strict, allowlist 없음
  - module은 첫 파일부터 bind, scope는 tree에서 도출
  - 규칙에 맞출 수 없는 파일은 결정을 인용한 exemption (`list-growth`, `list-registry`)
  - 나중에 추가한 규칙은 자기 커밋에서 `src/` 수정 또는 exemption
  - allowlist는 `src/`와 module 테스트 폴더 밖의 debt만, 줄기만 함 (`scope-entries`)
- 결정: ratchet은 양방향 strict
  - 목록의 위반을 고친 변경은 entry 삭제 전까지 실패
  - 최악 파일을 줄인 커밋에서 한도도 내림
- 결정: size cap은 주석 줄 포함
  - 설명을 주석으로 옮겨도 공간 확보 불가
  - 테스트가 각 한도를 최악 파일 몇 줄 안으로 유지
- 결정: cap에 닿은 역할 파일은 domain seam을 따라 sub-module로 분리
  - 같은 폴더의 다른 역할 파일, module root로 넘기기 금지
  - seam이 없으면 이유를 적은 파일별 cap exemption, 역할 cap 유지
- 결정: 판단이 필요한 배치·이름 규칙은 agent rule 문서, heuristic 테스트 금지
- 기각: eslint-plugin-boundaries, dependency-cruiser
  - 의존성 추가, 저장소는 이미 테스트를 규칙으로 사용
- 기각: `@typescript-eslint/no-magic-numbers`
  - building의 적중은 모두 이름 붙은 상수 안 단위 계수 (`5 * 60 * 1000`)
  - 통과할 만큼 넓은 ignore 목록은 새 magic number도 통과
- 기각: 넘친 코드를 `shared`로 이동
  - `shared`는 여러 feature가 공유하는 코드
- 기각: module·폴더 단위 cap
  - 필요 없는 파일의 한도까지 올림

### D11. 테스트는 소스 옆

- 결정: unit 테스트는 소스 옆 `<name>.spec.ts`
  - route와 infra 테스트는 `__tests__`
  - spec은 소스와 함께 type-check, `dist`에 build 안 함
  - 테스트 전략은 ADR 0011

### D12. 구조 이전은 guardrail 먼저, 단계마다 PR 하나

- 결정: 여러 module에 걸친 구조 이전의 순서와 단위
  - guardrail 먼저, provider가 consumer보다 먼저, 위험한 단계는 마지막
  - 단계마다 PR 하나, `dev` → `main` 배포 뒤 production response diff로 검증
  - 구조 커밋 중 route 테스트 assertion 수정 금지
  - `git mv`는 수정과 별도 커밋, rename 감지가 실제 diff를 보임
  - 단계마다 저장 데이터 이전 없음, PR revert가 완전한 rollback

### D13. 저장소 경계의 shape는 writer가 정의

- 결정: writer가 자기 validator로 schema 소유
  - server zod, crawler pydantic, ai FastAPI
  - 저장소나 언어를 넘으면 JSON Schema와 golden fixture 공개
  - reader는 생성하거나 fixture로 테스트, 재정의 금지, 관대하게 읽음
- 결정: provider가 자기 API의 양방향 정의 (server의 HTTP API, ai의 API)
- 결정: relay는 payload를 소유하지 않음
  - Cloud Function은 targeting만 추가, data field 통과
  - `actionType`, `actionValue`의 의미는 server, push payload는 server 소유
- 결정: 같은 저장소의 deployable 사이는 import, export 금지
  - 한 deployable이 쓰고 다른 쪽이 읽는 shape(`bus_cache`, `shuttle_eta`)는 `src/`에 정의 하나
  - 규칙 단위는 저장소 아닌 deployable
- 결정: 경계별 원천과 엄격도
  - 외부 → server: D4 minter, `.client`에서 parse, 의존하는 field만 strict
  - server `src/` ↔ `scripts/`: `.schema`, equivalence spec, dataset은 compile된 server 코드 (ADR 0013 D5)
  - poller → api: `src/`의 공유 정의 import, export 없음
  - crawler → `notices` → server: crawler `NoticeDocument`, writer strict, reader open
  - server → app, web, mini app: `.wire` zod와 fixture, client는 관대
  - server → FCM Cloud Function → 기기: `.wire` zod, relay와 기기는 관대
  - push `webview`·`external` link: 모든 절대 https URL 허용
  - crawler ↔ ai: ai의 FastAPI OpenAPI, 양쪽 strict
  - brand와 고정 envelope: export 없음, wire는 route의 `data`와 추가 `meta`만
- 결정: wire schema는 손실 없이 draft-07 JSON Schema로 export
  - `transform`, `refine`, `brand`, `pipe`, strict object 금지 (`wire-schemas`)
  - strict object 없음, 옛 사본을 가진 consumer도 새 field 수용
  - draft-07은 consumer 생성기(json2ts, quicktype)의 입력
  - pydantic은 2020-12, consumed export는 producer마다 target 선택
- 결정: `.schema`가 wire schema를 감쌈, 역방향 금지
  - brand, refinement, transform은 내부에만
- 결정: controller의 wire 반환 타입이 보낸 shape를 schema에 묶음
  - 변수의 추가 field는 `tsc` 통과, fixture 검사가 검출 (`wire-routes`)
- 결정: backfill한 wire는 지금 제공하는 그대로 기록, 안 읽는 field 포함
  - 공개가 response를 바꾸지 않음, field 제거는 별도 동작 변경
- 결정: export는 Jest 안에서 실행, drift가 `npm test` 실패
  - `dist` 기반 script는 build 뒤에만 drift 검출
  - Node type stripping은 `src/`의 확장자 없는 import 해석 불가
  - ts-node, tsx는 새 의존성
- 결정: fixture는 production capture에서 다른 shape만 잘라냄, 사용자 데이터 없음
  - push payload fixture는 합성, 무엇을 본떴는지 기록
  - schema는 consumer에게 open, server 자기 fixture에는 closed
- 근거: zod 4.6.5 측정(2026-10), export가 `custom`·`date`만 throw, `refine`·`brand`는 조용히 누락
- 기각: JSON Schema 우선 umbrella와 언어별 code 생성
  - TypeScript 생성기 약함 (`json-schema-to-zod` 2026-06 archive)
  - brand 표현 불가, 원천이 writer에서 멀어짐
- 기각: MongoDB `$jsonSchema`를 원천으로
  - draft-4 부분집합 (`integer`, `$ref`, `format`, `const` 없음), code 생성 없음
  - `error` mode가 crawler나 push를 멈출 수 있음
- 기각: crawler를 TypeScript로 재작성
  - 코드량과 HTML stack 재작성 부담, ai는 Python 유지
- 기각: fixture만
  - `articleNo: string` 같은 타입 drift는 fixture가 우연히 담을 때만 검출
- 기각: server zod나 ts-rest를 app에 배포
  - 옛 OTA bundle이 남아 strict client가 새 field에 깨짐
  - ts-rest는 controller 구조 변경
- 기각: `.schema` 안 wire schema, `z.registry()`
  - 공개·내부 schema 혼합, 감싸는 방향을 파일마다 검사 불가
  - 등록은 잊기 쉬운 부수 효과
- 기각: suffix `.contract`
  - umbrella의 contract와 이름 충돌

### D14. module마다 형식을 검사하는 아키텍처 문서 하나

- 결정: feature module마다 explanation 문서 하나, module template 복사
  - module별 agent rule 문서가 로드
  - 형식 검사: markdownlint MD043, `module-docs`, `glossary-coverage`
  - glossary의 `Not` 열은 ESLint `glossary/<module>` `id-denylist` block
- 결정: arc42 §3 context 표, §12 glossary, Bounded Context Canvas 구성
  - 고정 표 2개: context 표, glossary
  - 200줄 이하, 에이전트가 통째로 로드하는 크기
  - field 단위 reference는 생성된 contract (Diátaxis)
  - Mermaid `flowchart` 하나, 라벨 붙은 단방향 화살표
  - Invariants는 ADR 인용, 재서술 금지
- 결정: 검사 아닌 review 대상
  - Context가 소유와 mirror를 구분하는지
  - glossary와 field 행이 사실인지
- 기각: Vale
  - npm 밖 Go binary, `src/` 읽기 불가
- 기각: frontmatter schema를 둔 remark-lint
  - key 6개에 의존성 4개
- 기각: lychee, markdown-link-check
  - `module-docs`가 로컬 link 검사
- 기각: custom markdownlint rule
  - `src/` 읽기 불가
- 기각: arc42 전체 template
  - module 하나에는 대부분 빈 칸
- 기각: naming rule 문서 안 glossary
  - `src/` 수정마다 로드, 검사 대상 없음
- 기각: 자유 형식 문서
  - map·notices 문서가 487줄·194줄, 형식 2개
