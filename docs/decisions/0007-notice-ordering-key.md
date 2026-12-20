# 0007. 공지 목록은 불변 key `(date, _id)`로 정렬

- 문제: 정렬 key `crawledAt`이 30분마다 바뀌어 같은 날 공지 순서가 뒤바뀜
- 결정: `{date: -1, _id: -1}`로 정렬, `crawledAt`은 정렬에서 제외

## 결정

### D1. 목록은 `{date: -1, _id: -1}`로 정렬

- 결정: 목록 정렬 key `{date: -1, _id: -1}`, `crawledAt` 제외
  - `date`는 일 단위 문자열, 같은 날 순서는 `_id`
  - `_id`는 다시 쓰이지 않음, 시각이 삽입 순서
  - `crawledAt`은 crawl 생존 표시로만 사용
  - 같은 날 수정된 공지도 순서 유지
- 근거: 2026-09-06, crawl tick 1회 뒤 39개 `(sourceId, date)` 묶음 순서 뒤바뀜

### D2. 읽기 index는 정렬을 따르고 hint로 고정

- 결정: 목록 읽기는 정렬을 따르는 `FORCE_INDEX`에 hint
  - hint한 index는 배포된 어느 버전도 hint하지 않을 때만 삭제
  - 없는 index에 `hint()`는 `BadValue`, 모든 목록 요청 500
- 근거: 2026-04-26, hint로 여러 source 읽기의 `keysExamined` 904 → 465
