# 0003. 공지 push는 Cloud Function이 보내고 claim lease로 중복 차단

- 문제: 여러 process가 같은 공지를 sweep, device token은 Firestore에 있음
- 결정: 서버는 대상만 정하고 Cloud Function이 발송, claim lease로 중복 차단

| ID | 결정 |
| --- | --- |
| D1 | 서버는 공지와 topic만 정하고 Cloud Function이 발송 |
| D2 | crawler ping이 주 경로, poller cron sweep이 보조 |
| D3 | 공지 하나는 claim lease로 한 sweep만 처리 |
| D4 | 실패한 send는 lease를 풀고 횟수 상한까지 재시도 |

## 결정

### D1. 서버는 공지와 topic만 정하고 Cloud Function이 발송

- 결정: 서버가 `FCM_FUNCTION_URL`의 Cloud Function을 공지의 topic과 함께 호출
  - Cloud Function이 Firestore `devices`를 읽고 FCM v1로 발송
  - Cloud Function은 저장소 밖에서 관리
- 근거: device token, 구독, 알림 설정은 app이 Firestore에 기록
- 감수: 발송 경로가 서버, Cloud Function, crawler 3곳에 나뉨
- 기각: 서버에서 FCM Admin SDK로 직접 발송
  - token·구독 원본을 MongoDB에 복사, 두 원본 동기화 필요

### D2. crawler ping이 주 경로, poller cron sweep이 보조

- 결정: sweep 시작 경로 2개
  - 주 경로: crawler의 `POST /internal/notices/dispatch-pending`
  - crawler는 새 공지를 저장한 crawl 주기 뒤에만 호출
  - 보조 경로: poller의 cron sweep, `DISPATCH_SWEEP_ENABLED`로 켬
  - cron sweep은 놓친 ping 보충

### D3. 공지 하나는 claim lease로 한 sweep만 처리

- 결정: sweep이 후보 공지에 `dispatchClaimedAt`을 원자적으로 기록해 claim
  - lease보다 어린 claim이 있는 공지는 다른 sweep이 건너뜀
  - `claimLeaseMs`: Cloud Function timeout보다 길고 몇 분 이내
  - 느린 Cloud Function 왕복에도 재claim 없음
  - 죽은 dispatcher의 claim은 몇 분 안에 풀림
- 근거: api replica 전부와 poller가 같은 공지를 sweep

### D4. 실패한 send는 lease를 풀고 횟수 상한까지 재시도

- 결정: 예외로 끝난 send는 claim 해제, 다음 sweep에서 재시도
  - 재시도 상한 `maxAttempts`
  - 한 sweep의 claim 상한 `sweepBatchCap`
  - 오래된 공지는 age gate로 제외 (ADR 0008)
- 감수: timeout 뒤 실제로 전달된 send도 재시도, 2회 발송 가능
