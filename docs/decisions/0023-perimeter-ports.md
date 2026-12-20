# 0023. 접근 결정은 포트 뒤에 두고 구현은 mode가 선택

- 문제: 접근 결정이 middleware, infra helper, controller에 흩어짐
- 결정: 접근 결정을 포트 9개 뒤에 두고, 구현은 필수 `PERIMETER_MODE`가 선택

| ID | 결정 |
| --- | --- |
| D1 | 포트 9개를 파일 하나에 선언 |
| D2 | 기본값 없는 필수 mode |
| D3 | mode 검사는 두 층 |
| D4 | `overlay` 구현은 opaque entry 하나 |
| D5 | CORS는 의존성 주입 뒤에 적용 |
| D6 | 서명 호출은 받은 그대로 검사 |
| D7 | 포트마다 contract suite와 fake |
| D8 | 경계는 ESLint와 아키텍처 테스트로 강제 |

## 결정

### D1. 포트 9개를 파일 하나에 선언

- 결정: 포트마다 abstract class, 그 class가 Nest injection token
  - 선언 파일은 `perimeter.ports` 하나
  - 실제 구현이 둘 이상인 role은 abstract class token (ADR 0010 D1)
  - 문서와 오류 메시지의 포트 이름은 `PORT_LABELS`
  - `REQUEST_AUTHENTICATOR`: 요청의 principal 판정
    - anonymous, user, 우리 서비스, rejected
    - 인증 middleware가 limiter보다 먼저 호출
    - access line 필드(`accessLogFields`, 문자열 평면 record)를 함께 반환 가능
  - `RATE_LIMIT_POLICY`: rate-limit class별 handler
    - limiter middleware class와 route binding이 호출
  - `ACCESS_POLICY`: principal의 access class 사용 허용 여부
    - 거부는 `unauthenticated`(401) 또는 `forbidden`(403)
    - `@AccessRoute(…)`가 묶는 `AccessRouteGuard`가 호출
    - 인증 middleware 뒤, pipe 앞
  - `INTERNAL_AUTHORIZER`: 호출자의 internal scope 사용 허용 여부
    - `@InternalRoute(…)`가 묶는 `InternalScopeGuard`가 호출
  - `MINIAPP_PUSH_AUTHORIZER`: 경로의 미니앱으로 보내기·읽기 허용 여부
  - `MINIAPP_PUSH_QUOTA`: 보내기가 설정된 quota 안인지
    - 둘 다 push sender 서비스가 모든 push route에서 호출
  - `PUSH_CONTENT_POLICY`: push 초안 저장·전송 허용 여부
  - `ORIGIN_TRUST`: 브라우저 origin의 응답 읽기 허용 여부(CORS)
  - `OUTBOUND_POLICY`: 목적별 URL fetch 허용과 요청 방식, 첨부 proxy가 호출
  - `ABUSE_SIGNALS`: 보안 관련 이벤트의 행선지
  - 포트 5는 token 2개, token은 총 10개
  - principal의 서비스 종류는 `kind: "service"`, `serviceId`로 이름
    - access policy가 서비스의 class 사용을 판정
    - rate-limit policy는 `serviceId`를 key로 사용 가능
  - 포트는 Express 요청 대신 요청 view(`PerimeterRequest`)를 받음
    - method, 받은 그대로의 request target, IP, header reader
    - 서버 없이 구현 테스트 가능
  - 예외: `RATE_LIMIT_POLICY`는 Express handler 반환
    - limiter는 일반 라이브러리 middleware 그대로
  - 공개로 남는 것: middleware·guard binding, principal·decision 타입
  - 공개로 남는 것: scope·rate-limit class·access class 이름
  - 공개로 남는 것: 401, 403, 429 응답 모양, push 초안 타입과 400 모양
  - 공개로 남는 것: outbound purpose enum
  - 공개로 남는 것: `/app/config` wire와 first-party origin 표
  - 클라이언트가 관찰하는 상태 코드, `Retry-After`, CORS 헤더는 관찰 가능하게 유지
  - `perimeter.ports`가 바뀌면 `PERIMETER_PORTS_VERSION` 증가
    - scope나 class 이름 제거 포함
- 근거: 정책은 이 코드 릴리스 없이 바뀜, 보안은 정책 비공개에 의존하지 않음
- 감수: 포트 변경은 이 저장소와 구현 양쪽에 걸침
- 기각: 포트마다 interface와 문자열·Symbol token
  - ADR 0010 D1은 abstract class token 사용

### D2. 기본값 없는 필수 mode

- 결정: `PERIMETER_MODE`가 모든 구현의 출처를 선택, 기본값 없음
  - `NODE_ENV`, `ROLE`, `PORT`처럼 실행 맥락마다 설정
  - 렌더된 `.env`에 없음
  - `overlay`: 이미지에 빌드된 opaque entry 하나의 구현
    - compose 파일과 `verify:serve`가 설정
  - `local-dev`: 공개 `LocalDev…` class, `npm run dev`가 설정
  - `test`: 구현 없음, Jest 설정이 지정
    - token마다 처음 쓸 때 포트 이름과 함께 throw하는 stub
  - `local-dev` authenticator: 공개 project id로 Firebase ID token 검증
    - 자체 Firebase app, 캐시와 trust 규칙 없음
  - `local-dev` limiter: rate-limit class마다 자체 limiter, IP당 고정 한도 하나
    - class 2개에 묶인 route는 class마다 한 번씩 셈
  - `local-dev`: 모든 access class, internal scope, push sender 허용
  - `local-dev` CORS: `http://localhost`, `http://127.0.0.1` origin만 신뢰
  - `local-dev` outbound: 모든 host의 http·https URL 허용
    - 주소 검사 유지: loopback, private, link-local 주소 금지
    - literal, DNS 응답, redirect hop 모두 검사
  - `local-dev` class마다 생성 시 운영 perimeter가 아니라는 banner 로그
  - `local-dev` filter가 모든 route에서 다음 요청 거부
    - proxy 헤더(`Forwarded`, `X-Forwarded-*` 등)가 있는 요청
    - loopback 이름이 아닌 `Host`
    - http·https loopback origin이 아닌 `Origin`
    - `Origin` 없이 `Sec-Fetch-Site: cross-site`
    - tunnel, rebinding DNS 이름, 타 사이트의 simple POST 차단
  - 필수 `HOST`: 서버는 모든 interface가 아닌 `config.host`에서 listen
    - 개발은 loopback 주소, 컨테이너는 `0.0.0.0`
  - `RATE_LIMIT` runtime switch 없음, 개발 perimeter 설정은 `local-dev` 하나
- 기각: 기본 거부하는 공개 기본 구현
  - 읽고 유지할 정책이 하나 더 생김
  - 구현을 잃은 빌드가 그 구현으로 조용히 실행

### D3. mode 검사는 두 층

- 결정: mode 검사는 infra 계층 import 없이 두 층으로 실행
  - 검사 파일은 `perimeter-mode.rules`
  - 1층: `config` import 시, boot와 배포 전 dry-load, 문자열 검사만
    - `PERIMETER_MODE` 없음 또는 모르는 값
    - `local-dev`인데 `NODE_ENV=development` 명시 없음
    - `local-dev`인데 loopback 아닌 `HOST`
    - `test`인데 `NODE_ENV=test` 아님
    - listen하는 프로세스에 `HOST` 없음
    - `overlay`인데 entry가 resolve되지 않음
    - 아무것도 load하지 않음, `config`는 error reporter보다 먼저 실행
  - 2층: `validateEnv()`, Nest bootstrap, `ConfigModule`, dry-load
    - `overlay`에서 entry load
    - entry의 `portsVersion`이 `PERIMETER_PORTS_VERSION`과 같음
    - 포트마다 그 포트를 상속한 class
    - entry의 `settingsErrors()`가 설정 section 허용
  - `NODE_ENV=test`에서도 perimeter 검사가 누락 값 early return보다 먼저
  - override 없음
  - boot 줄이 mode 로그, `overlay`에서는 overlay 빌드 식별자도
- 근거: 필수 값 누락은 boot와 dry-load를 멈춤 (ADR 0004)
- 기각: `config`에서 overlay를 load해 첫 import부터 전부 거부
  - `config`는 error reporter보다 먼저 실행
  - overlay가 닿는 module이 `config`를 import
  - 1층 문자열 검사와 2층 load가 같은 이미지를 거부

### D4. `overlay` 구현은 opaque entry 하나

- 결정: 구현 집합은 `PerimeterClasses` record, `overlay`는 entry 하나
  - record는 포트마다 class 하나
  - 생성자 인자 `PerimeterDeps`: logger, `now`, host, Firebase project id
  - `PerimeterDeps`: scope별 internal token, 공유 counter, 설정 section
  - host는 poller에서 null, poller는 listen하지 않음
  - 모든 role이 모든 class 생성, poller 포함
  - 생성자는 logger, 시계, host, 설정만 읽음, token은 읽지 않음
  - 생성은 자기 상태 외 부작용 없음
  - entry `perimeter.overlay`가 `{ portsVersion, classes, settingsErrors }` export
  - overlay의 import: ports 파일, 패키지, `PERIMETER_SHARED_MODULES`
    - link·미니앱 target 검사, outbound 주소 guard, log throttle
    - 그 밖의 이 저장소 코드 import 없음
  - 구현 파일 이름은 구현하는 포트 이름(`request-authenticator`)
  - 구현을 생성하는 곳은 perimeter 루트 파일 3개뿐
    - `perimeter-registry.rules`: mode별 class 선택, `test`는 throw stub
    - `perimeter.config`: `PerimeterDeps`와 provider 구성
    - mode의 class는 프로세스마다 1번 load, 포트마다 1번 생성
    - `perimeter-overlay.rules`: `OVERLAY_ENTRY`를 `require` 1번으로 load
    - 그 `require`가 `require()` 금지의 유일한 예외 (ADR 0010 D9)
  - `PerimeterModule`(`@Global()`)이 provider 등록
    - `AppModule`이 가장 먼저 import, `buildTestApp`이 모든 test app에 추가
  - 빌드는 `dist/`를 먼저 비움, 이전 빌드의 entry는 load 불가
  - `OVERLAY_ENTRY`는 gitignore된 경로, 저장소의 어떤 코드도 import하지 않음
  - overlay가 없으면 Jest가 `OVERLAY_ENTRY`를 대역 entry로 매핑
    - LocalDev class마다 빈 subclass, 어떤 section이든 허용하는 설정 검사
    - 공개 test는 모든 유효 overlay에 성립하는 것만 assert
    - `overlayResolveErrors()`의 `require.resolve`는 Jest virtual mock이 받지 못함
  - 설정 section: 이름이 `PERIMETER_SETTINGS_RE`에 맞는 변수 전부
    - `PERIMETER_SETTINGS` 뒤에 `_`와 대문자 단어 반복
    - 값마다 base64url JSON, quoting 층이 값을 바꾸지 못함
    - 이름→값 record 하나로 전달(`PerimeterDeps.settings`, `perimeterSettingsOf`)
    - entry의 `settingsErrors(sections)` 하나가 읽는 section 전부 검증
    - 오류마다 변수 이름 명시
    - 구현마다 필요한 section만 parse
    - section마다 strict, 읽는 section이 없으면 boot 실패, 기본값 없음
    - 읽지 않는 section은 무시
    - 새 종류의 수는 새 section, 기존 section에 key 추가 금지
    - 이전 이미지가 아는 section을 그대로 읽음
    - required env 목록은 section을 패턴 대신 이름 하나씩 나열
    - section 안의 단위와 key는 이 저장소 밖
  - 공유 counter: `PerimeterCounters.increment(key, windowSeconds)`
    - 횟수와 `release` 반환, `release`는 같은 window에서 그 1회 취소
    - 거부된 보내기는 횟수 소비 없음
    - 모든 프로세스에 걸친 횟수, 저빈도 quota용
    - key·window마다 `perimeter_counters` upsert 문서 하나
    - TTL index로 만료, poller가 도는 곳에서만 생성 (ADR 0012 D3)
    - 요청마다 쓰지 않음
- 기각: 조건부 package import(`#perimeter`, custom condition)
  - 차점, 정적 import에 `require` 예외 없음
  - 모든 entry point, Jest, knip에 condition 설정 필요
- 기각: 구현이 config와 logger를 직접 읽음
  - 구현이 infra 계층 절반을 import
  - mode 검사가 부작용 없이 load 불가

### D5. CORS는 의존성 주입 뒤에 적용

- 결정: CORS는 Nest `create` 반환 뒤, container의 `ORIGIN_TRUST`로 적용
  - `bootstrapHttpApp`이 Nest 전에 Express middleware 장착
    - helmet, 요청 로그, JSON body parser, 언어 middleware
  - CORS 적용 시점에는 모든 provider 생성 완료
  - bootstrap이 container에서 `ORIGIN_TRUST`를 읽어 origin callback 전달
  - `Origin` 헤더 없는 요청은 포트에 닿지 않음
  - 거부된 origin과 throw한 포트: `Vary: Origin`, `Access-Control-Allow-Origin` 없음
  - preflight는 그때도 `204`
  - throw는 로그
  - container 전에는 perimeter 코드 실행 없음
- 기각: Nest 전에 container 밖에서 `ORIGIN_TRUST` resolve
  - CORS는 이미 `create` 뒤 적용, 두 번째 생성 경로 불필요

### D6. 서명 호출은 받은 그대로 검사

- 결정: 서명 호출은 호출자가 보낸 그대로 검사
  - request target은 받은 그대로의 URL, query 포함
  - raw body는 기능이 나열한 경로(`RAW_BODY_ROUTE_PATHS`)에서만 수집
    - 서명된 send만, GET은 빈 바이트의 해시에 서명
    - history 읽기는 raw body 없음
    - `bootstrapHttpApp`은 경로를 호출자에게서 받음, 공유 계층은 route 이름 없음
    - `rawBody`를 읽는 handler는 모두 나열된 경로 (`raw-body-routes` 테스트)
  - body 검증 가능 여부는 ports 파일의 `isVerifiableSignedBody`
  - 서명 route는 `Content-Encoding`이 있는 body 거부
    - body parser는 디코딩된 바이트를 넘김
  - raw body 없는 POST는 unauthenticated
  - route binding(`toPushRefusal`)이 key로 서명된 모든 결정에 두 거부 적용
    - 구현의 결정과 무관
    - 구현은 key 없는 호출을 계속 판정
  - key 없이 허용된 호출은 서명 호출 아님, `local-dev`는 모든 호출 허용
  - 수집은 나열 경로와 정확히 일치, router는 끝 slash와 대소문자 무시
    - 서명 sender는 정확한 경로 호출: `/miniapps/<id>/notifications`
    - 끝 slash 없음, 소문자
    - 다른 형태의 POST는 raw body 없이 도착, 401

### D7. 포트마다 contract suite와 fake

- 결정: 포트마다 모든 구현이 지킬 contract suite, route test는 포트마다 fake
  - 자격 없음은 anonymous
  - 거부된 자격은 limiter에 닿지 않음
  - class의 handler는 호출마다 같은 instance
  - 거부는 공개 429 body
  - internal 결정은 boolean, 어떤 자격에도 throw 없음
  - outbound 거부는 `isBlocked`로 인식
  - token reader가 throw하는 deps로도 class 생성
  - push 결정은 모든 sender에 올바른 모양, throw 없음
  - access 결정은 모든 class·principal에 올바른 모양, throw 없음
  - 인증의 access line 필드는 문자열, 보낸 자격의 일부 없음
  - D6의 서명 route 거부는 binding의 것, route에서 테스트
  - 모든 구현이 같은 suite 실행
  - 정책인 동작은 그 정책을 가진 구현 옆에서만 테스트
  - route test는 닿는 포트를 `buildTestApp` override로 fake 주입
    - fake가 없으면 `test` stub이 포트 이름과 함께 실패
  - 기본 fake 2개: `FakeRateLimitPolicy`, 모두 허용하는 `FakeAccessPolicy`
    - 제한된 route는 모두 `RATE_LIMIT_POLICY`에 닿음
    - notices 목록·항목 route는 모두 `ACCESS_POLICY`에 닿음
    - 횟수, principal, 결정, 거부를 읽는 test는 자기 fake 전달
  - `buildTestApp`은 `FakeOriginTrust` 없이 보낸 `Origin`을 app 종료 때 표시
    - throw하는 CORS stub의 거부는 조용함

### D8. 경계는 ESLint와 아키텍처 테스트로 강제

- 결정: perimeter 경계는 ESLint 규칙과 아키텍처 테스트가 강제
  - perimeter는 공유 계층, 기능 module import 없음(`boundaries/perimeter-layer`)
  - 기능 코드와 http 계층은 `perimeter.ports`만 import
  - `local-dev`와 overlay는 perimeter만 import
  - overlay의 정적 import 없음(`boundaries/perimeter`, `boundaries/http`, 기능 block)
  - `eslint-syntax` 테스트가 `require` 1개와 inline disable 1개 고정
  - 구현은 ports 파일, 나열된 shared 모듈, 자기 폴더, 패키지만 import
    - `boundaries/perimeter-implementations`
    - overlay가 그것만으로 빌드
  - 포트마다 fake, contract suite, `LocalDev…` class (`perimeter-ports` 테스트)
  - `internal/` 아래 handler는 모두 `@InternalRoute(…)` (`internal-scopes` 테스트)
    - decorator 하나가 scope 설정과 `InternalScopeGuard` binding을 함께 적용
    - 절반만 적용 불가
  - perimeter 밖 호출 금지: `rateLimit(`, `verifyIdToken`, 상수 시간 token 비교
    - `perimeter/calls` 규칙
  - ADR 0010 D4 닫힌 role 어휘에 `.ports`와 `guard` 포함
    - `.ports`는 `perimeter.ports` 하나만
