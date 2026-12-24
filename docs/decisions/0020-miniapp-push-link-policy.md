# 0020. 미니앱 push는 허용된 링크만, 미니앱별 서명으로 받음

- 문제: push `route`가 app router에 그대로 닿아 임의 화면을 보낸 쪽 이름으로 엶
- 결정: route는 정확한 허용 목록, 링크는 typed action, 발송은 Ed25519 서명

| ID | 결정 |
| --- | --- |
| D1 | push route는 정확한 허용 목록 |
| D2 | URL과 미니앱은 typed action으로 |
| D3 | 저장된 이력은 다시 쓰지 않음 |
| D5 | 반복 발송은 저장된 행으로 응답 |
| D6 | 미니앱마다 자기 호출에 서명 |
| D7 | feed 행을 먼저 쓰고 발송 |

## 결정

### D1. push route는 정확한 허용 목록

- 결정: push `route`는 app 외부 링크 화면 또는 `/miniapp-feed/<sender id>`
  - 정확히 일치, query string과 뒤 경로 금지
  - 목록은 `PUSH_CONTENT_POLICY`가 보유 (ADR 0023)
  - 그 외 route는 기록·발송 전 400, 응답에 허용 route 목록
  - 화면 추가는 app의 외부 링크 목록 먼저, 그다음 `PUSH_CONTENT_POLICY`
- 근거: `/webview?url=` 같은 opener route는 임의 페이지를 보낸 쪽 이름으로 엶
- 기각: opener route denylist
  - app이 opener route를 더할 때마다 조용히 다시 열림, `/games`가 그 예

### D2. URL과 미니앱은 typed action으로

- 결정: 웹 페이지는 `webview`·`external` action, 값은 https URL
  - 미니앱은 `miniapp` action
  - `miniapp` 대상: 발송을 승인한 registry의 미니앱, 보낸 쪽이나 다른 미니앱
  - 홈 grid 숨김 여부와 무관
  - 게임과 미등록 id 금지
  - `/mini-app?id=` route 거부, 다른 미니앱 열기는 `miniapp` 대상

### D3. 저장된 이력은 다시 쓰지 않음

- 결정: D1 이전에 저장된 행은 발송 당시 action 유지
  - 공개 feed는 저장된 그대로 제공
  - 그런 행의 검사는 app의 feed 규칙

### D5. 반복 발송은 저장된 행으로 응답

- 결정: 발송의 `Idempotency-Key`를 그 발송이 쓰는 행에 저장
  - `{ miniAppId, idempotencyKey }` unique partial index로 한 발송만 key 차지
  - 같은 key 반복은 첫 행의 결과로 응답, Cloud Function 재호출 없음
  - 결과를 기록하기 전인 행은 `unknown` 응답
  - 내용이 다른 반복은 422
  - 발송은 claim 전에 key를 먼저 읽음, index는 동시 반복에만 필요
  - index는 poller가 생성 (ADR 0012 D3)
  - 거부된 `not_sent` 발송은 새 key로 재발송, 옛 key는 계속 `not_sent`
- 근거: Cloud Function은 timeout 뒤에도 발송 계속, `unknown`도 도달 가능
- 기각: 서버 측 재시도
  - 기기에 닿은 `unknown`과 아닌 것은 Cloud Function log만 구분

### D6. 미니앱마다 자기 호출에 서명

- 결정: 미니앱 backend가 발송과 이력 조회에 Ed25519 서명
  - 발송: `POST /miniapps/:id/notifications`
  - 이력: `GET /miniapps/:id/notifications/history`
  - 공개 키는 registry 항목의 `sender`에 `status`·`scopes`와 함께
  - 서버는 공개 키만 저장
  - `suspended`는 배포 없이 registry cache TTL 안에 발송 중지
  - 서명된 발송은 `Idempotency-Key` 필수, 서명이 key 포함
  - 가로챈 발송은 새 key로 replay 불가, 같은 key replay는 저장된 결과 (D5)
  - 검증은 `MINIAPP_PUSH_AUTHORIZER` (ADR 0023)
  - 발송 한도는 `MINIAPP_PUSH_QUOTA`
  - 공유 발송 token과 내부 push route 없음, `/internal/miniapps/*`는 404
  - 이 규칙 전 행은 key 없음
  - `SentNotificationDoc.idempotencyKey`는 선택 field
- 기각: 미니앱별 HMAC secret
  - 서버가 secret을 저장·보호해야 함

### D7. feed 행을 먼저 쓰고 발송

- 결정: 발송은 feed 행 저장, Cloud Function 호출, 결과 기록 순서
  - 행 저장이 실패하면 발송 없음
- 근거: 기기가 받은 push의 id는 이미 저장된 행을 가리킴
- 감수: 발송이 실패한 알림도 공개 feed에 남음
