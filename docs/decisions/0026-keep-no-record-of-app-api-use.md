# 0026. 서버는 앱의 API 사용 기록을 두지 않음

- 문제: 문서와 주석이 앱의 화면·파일·다음 버전을 기록, 검사는 없음
- 결정: 앱 사용 기록 없음, 앱이 맞출 값은 wire schema에 기록

| ID | 결정 |
| --- | --- |
| D1 | 앱의 API 사용을 기록하지 않음 |
| D2 | 앱이 맞출 값은 wire schema에 기록 |
| D3 | 서빙 필드 제거·변경 전 앱의 tag 빌드 확인 |
| D4 | 모듈 문서에 앱 사용 표 없음, `CONTRACT(skkuverse-app)` 없음 |
| D5 | 로컬 서버 how-to는 서버 쪽만 |

## 결정

### D1. 앱의 API 사용을 기록하지 않음

- 결정: 문서, 주석, 테스트, exemption 어디에도 앱의 API 사용을 쓰지 않음
  - 앱이 읽는 필드
  - 그 필드를 보여 주는 화면
  - 그 필드를 parse하는 앱 파일
  - 다음 앱 버전이나 OTA가 할 일
  - 그 상태의 소유자는 skkuverse-app
  - 서버의 약속은 유지: deprecated지만 서빙 중인 필드, 고정 값, 지우지 않는 key
  - 그런 문장은 약속만 남기고 앱 구절 삭제
- 근거: 2026-12-20, `src/` 주석이 인용한 앱 파일 19개 중 12개가 앱에 없음

### D2. 앱이 맞출 값은 wire schema에 기록

- 결정: 앱이 맞출 값은 `.wire` schema의 enum이나 regex로 기록
  - 예: 닫힌 이름 집합, id 형식
  - produced contract가 모든 클라이언트에 그 값을 전달
  - 앱을 가리키는 주석은 그 인코딩으로 교체
  - 실제 제약이 아니면 주석 삭제
  - 제약은 주석이 아닌 타입, 테스트, lint
- 기각: 경로 없는 `CONTRACT(skkuverse-app)` 유지
  - 여전히 주석으로 쓴 제약
- 기각: 서버와 앱이 공유하는 값을 손으로 유지하는 파일
  - 낡는 목록이 하나 더 생김
  - wire schema가 그 파일이고 검사됨

### D3. 서빙 필드 제거·변경 전 앱의 tag 빌드 확인

- 결정: 서빙 필드를 지우거나 바꾸기 전 그 필드를 읽는 앱 빌드를 tag에서 확인
  - skkuverse-app의 `ota/prod/*` tag
  - 앱에 release tag가 있으면 그 tag도
  - branch가 아닌 tag
  - 필드 제거·변경 리뷰는 이 확인을 요구
- 근거: 운영 OTA가 `main`에서 tag됨, 설치된 빌드를 모두 담은 branch 없음
- 감수: 어느 빌드가 필드를 읽는지 이 저장소의 문서로는 답할 수 없음

### D4. 모듈 문서에 앱 사용 표 없음, `CONTRACT(skkuverse-app)` 없음

- 결정: 모듈 문서는 `Field | App use` 표를 두지 않음
  - 모듈 문서의 고정 표는 context 표와 glossary 둘 (ADR 0010 D14)
  - `module-docs` 테스트는 그 표를 요구하지 않음
  - `CONTRACT(skkuverse-app)` 주석을 쓰지 않음
- 기각: 표를 유지하고 앱에서 재생성
  - 버전별 필드 사용은 앱 소유
  - 생성해도 앱이 맞춰 주지 않는 두 번째 기록

### D5. 로컬 서버 how-to는 서버 쪽만

- 결정: 로컬 클라이언트용 서버 실행 how-to는 서버 쪽만 다룸
  - runtime switch, CORS, 기기마다 닿는 주소
  - 로컬 실행에서도 운영에 닿는 것, 서버 자체 실패
  - 앱 dev build 설정은 앱 저장소 문서 몫
- 기각: how-to 전체 삭제
  - 다른 곳에 없는 서버 사실 보유
  - 로컬 실행이 운영으로 보내는 것, `LOCAL_DEV_ONLY`와 boot 실패 행
  - runtime switch를 둔 이유
