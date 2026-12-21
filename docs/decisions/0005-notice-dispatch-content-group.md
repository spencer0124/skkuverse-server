# 0005. 교차 게시된 공지는 cluster 단위로 한 번 push

- 문제: 한 CMS 글이 게시판마다 별도 문서, 두 게시판 구독자가 같은 push를 2번 받음
- 결정: `dupOf` cluster마다 Cloud Function 호출 1회, 이미 닿은 topic 제외

| ID | 결정 |
| --- | --- |
| D1 | sweep 안의 같은 `dupOf` cluster는 Cloud Function 호출 1회 |
| D2 | sweep은 batch를 먼저 claim한 뒤 group 구성 |
| D3 | 늦게 claim된 사본은 cluster가 못 닿은 topic에만 push |
| D4 | `MAX_TOPICS_PER_PUSH`은 Cloud Function topic 한도 이하 |
| D5 | group 대표는 topic 있는 member 중 가장 낮은 `sourceId` |
| D6 | sweep 요약에 `cfCalls`·`dedupedDocs` 추가 |

## 결정

### D1. sweep 안의 같은 `dupOf` cluster는 Cloud Function 호출 1회

- 결정: 한 sweep에서 cluster key가 같은 공지를 한 group으로 묶음
  - cluster key: crawler가 쓰는 `dupOf`, 없으면 그 공지의 `_id`
  - group은 member topic의 합집합으로 호출 1회
  - Cloud Function은 한 호출의 topic을 `array-contains-any` 1회로 조회
  - 정확히 같은 사본만 묶음, 유사도 판정 없음
  - 새 교차 게시 묶음에도 코드 변경 없음
- 근거: 2026-08-04, 8개·16개 게시판 교차 게시 묶음이 topic별 호출로 중복 push
- 감수: 동시 sweep 2개가 group을 나누면 중복 push 가능
  - `sweepInFlight`는 process 하나만 막음
- 기각: 교차 게시 묶음을 코드에 고정
  - 새 게시판마다 배포, 아무도 모르는 묶음은 놓침
- 기각: crawler가 정식 문서 하나만 저장
  - crawler의 key 소유와 게시판별 목록이 깨짐 (umbrella ADR 0001)
- 기각: topic을 최대 10개씩 나눠 여러 번 호출
  - 나눈 호출이 중복의 원인

### D2. sweep은 batch를 먼저 claim한 뒤 group 구성

- 결정: 한 sweep의 claim을 모두 마친 뒤 group 구성
  - `sweepBatchCap`은 group이 아닌 문서 수
- 기각: 하나씩 claim하고 바로 발송
  - 형제 사본을 보기 전에 한 사본이 먼저 발송

### D3. 늦게 claim된 사본은 cluster가 못 닿은 topic에만 push

- 결정: claim 뒤 같은 `dupOf`의 push된 다른 사본을 읽음
  - skip으로 기록된 사본은 제외
  - cluster 최근 push가 `REPOST_PUSH_AFTER_DAYS` 이내면 그 topic은 도달
  - group은 도달 안 한 topic에만 push, 도달 topic은 `excludeTopics`
  - 남은 topic이 없으면 `pushSkippedReason: "duplicate"` skip
  - skip은 push 아님, topic 도달과 기간 갱신 없음
  - 기간은 topic별이 아닌 cluster 기준
  - 최근 push 뒤 `REPOST_PUSH_AFTER_DAYS` 이상 지난 사본은 전체 push
- 근거: 2026-06·07, 교차 게시 group 54개 중 16개(30%)가 5분 넘게 분산
- 기각: sweep 간 사본을 잡는 `notice_dispatch_log` collection
  - collection·migration·정합성 비용, `dupOf`가 이미 cluster 지정

### D4. `MAX_TOPICS_PER_PUSH`은 Cloud Function topic 한도 이하

- 결정: 한 호출의 topic 상한 `MAX_TOPICS_PER_PUSH`, Cloud Function 한도를 넘지 않음
  - 올릴 때는 Cloud Function 한도를 먼저 올림
  - 한도를 넘은 payload는 400, 재시도 뒤 영구 실패
  - 16개 게시판 group의 topic 합집합 16개
- 근거: Firestore `array-contains-any` 한도 30개

### D5. group 대표는 topic 있는 member 중 가장 낮은 `sourceId`

- 결정: push deep link는 topic 있는 member 중 `sourceId`가 가장 낮은 사본
  - `skku-main`처럼 topic 없는 mirror는 대표 제외
- 근거: 같은 CMS 글의 사본, 내용 동일

### D6. sweep 요약에 `cfCalls`·`dedupedDocs` 추가

- 결정: sweep 요약에 병합률 측정용 `cfCalls`·`dedupedDocs` 기록
  - crawler는 `processed`·`sent`·`failed`만 읽음, 추가 field는 호환
