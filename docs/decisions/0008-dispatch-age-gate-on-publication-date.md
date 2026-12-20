# 0008. 공지 push는 게시일 기준 14일 안에서만

- 문제: age gate가 30분마다 바뀌는 `crawledAt` 기준, crawl 주기에 묶임
- 결정: 공지의 `date`를 `Asia/Seoul`로 계산, 14일 이내만 push

| ID | 결정 |
| --- | --- |
| D1 | age gate는 공지의 게시 `date` 기준 |
| D2 | 기간은 14일 (`maxAgeDays`) |
| D3 | 날짜 하한은 `Asia/Seoul`로 계산 |
| D4 | dispatch partial index는 `date`로 시작 |

## 결정

### D1. age gate는 공지의 게시 `date` 기준

- 결정: claim 조건의 나이는 공지 `date`로만 판단, `crawledAt` 제외
  - gate 목적: 장애 뒤 오래된 "새" 공지 push 폭주 방지
  - 오래됨은 crawl 일정이 아닌 공지의 속성
  - `date`는 불변, crawl 주기·page 0 변동과 무관
  - 다시 켠 source의 옛 backlog도 자체 날짜로 영구 제외
- 근거: crawler가 page 0 공지의 `crawledAt`을 30분마다 갱신 (ADR 0007 D1)
- 감수: 14일보다 전에 게시된 공지는 새로 발견돼도 push 없음

### D2. 기간은 14일 (`maxAgeDays`)

- 결정: `date`가 14일 이내인 공지만 claim
- 근거: 2026-08-01 이후 전 push의 `pushedAt − date` 최대 10.6일

### D3. 날짜 하한은 `Asia/Seoul`로 계산

- 결정: 하한 `YYYY-MM-DD`를 `Asia/Seoul` 날짜로 계산
  - crawler가 `date`를 KST로 기록
- 근거: UTC 하한은 하루 중 9시간 동안 하루 빠름

### D4. dispatch partial index는 `date`로 시작

- 결정: 미발송 공지만 담는 partial index, key는 claim 정렬과 같고 `date`로 시작
  - index 변경은 필요한 코드보다 한 배포 먼저 (ADR 0012 D3)
- 근거: index가 없으면 planner가 sweep마다 collection 전체 scan
