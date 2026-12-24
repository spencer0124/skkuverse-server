# 0031. v2 공지 읽기는 글당 한 행, 직접 펼친 일정, cache 읽기 1회의 장소 창

- 문제: 한 글의 사본이 여러 공지, 일정·캘린더·장소 창에 맞는 library와 index 없음
- 결정: 목록은 scan으로 글당 한 행, 일정·ics는 직접 작성, 장소는 cache 읽기 1회

| ID | 결정 |
| --- | --- |
| D1 | 목록은 page 너머까지 scan해 글당 한 행 제공 |
| D2 | 일정 occurrence는 직접 펼침 |
| D3 | 캘린더 export는 직접 작성해 file로 반환 |
| D4 | 장소 창은 cache 읽기 1회에서 계산 |
| D5 | detail은 본문 하나만, 모든 읽기는 field 명시 |
| D6 | 공유 링크는 글 번호가 아닌 `shareCode`로 |

## 결정

### D1. 목록은 page 너머까지 scan해 글당 한 행 제공

- 결정: cursor 뒤 `CLUSTER_SCAN_FACTOR × (limit + 1)`행을 scan
  - scan은 행 위치와 글을 정하는 field만 읽음 (`SCAN_PROJECTION`)
  - 같은 글의 사본이 앞에 없을 때만 행 유지
  - batch 안 앞 사본은 이미 보유, 나머지는 cursor 이전 사본 조회
  - `limit + 1`행이 차거나 목록 끝까지, 최대 `MAX_SCANS_PER_PAGE`회
  - scan이 다 떨어진 page는 짧게 제공, `hasMore` true
  - 다음 page는 마지막 scan 행 뒤에서 재개
  - 제공 행은 `_id`로 전체 읽기
  - 제공 행은 목록 순서상 첫 사본, 두 정렬 key는 crawler가 안 바꿈
  - `crawledAt`·`views` 갱신에도 행 변화 없음, 한 글은 한 page에만
  - poller가 boot 때 읽기 index 생성 (ADR 0007 D2)
  - 모든 목록 읽기와 scan에 hint
  - crawler 소유 index는 unique `articleNo_1_sourceId_1`뿐
- 근거: 2026-10-29 `_dev`, 계수 5에서 주요 탭 전 page가 scan 1회로 채워짐
- 감수: 사본이 길게 이어지면 page가 `limit`보다 짧음, 목록 끝은 `hasMore`만 표시
- 기각: scope 전체를 `dupOf`로 `$group`
  - page 1 전에 scope의 모든 공지를 읽음

### D2. 일정 occurrence는 직접 펼침

- 결정: crawler가 저장한 반복 규칙을 직접 작성한 code로 펼침
  - 반복: `daily`, 또는 `weekly`와 `byDay`, 날짜 `until`
  - interval, count, time zone 없음
  - 제외 날짜 `exdate`, gap, 추가 날짜, part
- 감수: crawler 일정 schema의 새 반복 형식마다 전개 code와 export 규칙 추가
- 기각: rrule.js
  - README상 규칙에 안 맞는 `DTSTART`를 빠뜨림, RFC 5545 위반
- 기각: iCalendar library
  - 일반 기간의 `exdate`, `gaps`, `24:00`은 iCalendar 의미 없음

### D3. 캘린더 export는 직접 작성해 file로 반환

- 결정: `GET /v2/notices/:sourceId/:articleNo/schedule.ics`는 `StreamableFile` 반환
  - `ResponseInterceptor`가 그대로 통과, `@Res()` 없음
  - iCalendar text는 detail이 제공하는 항목으로 직접 작성
  - 시작이나 끝이 날짜 범위(`latest`)인 항목 제외
  - 범위 중 하루를 고르면 지어낸 날짜
- 근거: 필요한 iCalendar 범위가 작음, library 의존성 없음

### D4. 장소 창은 cache 읽기 1회에서 계산

- 결정: `GET /v2/notices/places`는 cache 기간마다 place id 있는 공지를 1회 읽음
  - 일정 parse 결과와 답한 창을 다음 읽기까지 보관
  - 창은 memory에서 계산
  - poller가 place id 경로마다 sparse index 유지
  - planner가 filter의 `$or`를 두 index로 처리, hint 없음
  - index가 없으면 collection scan, 오류 없음
- 근거: 일정 경계 날짜가 6개 field에 분산, `until` 없는 반복은 끝 없음
- 감수: replica마다 장소 있는 공지 전체를 memory에 보관
  - 새 공지는 cache 기간 1회 안에 반영
- 기각: 두 경로를 한 partial index로
  - MongoDB 8.0 planner가 hint 있을 때만 사용, index 없으면 읽기 실패
- 기각: 게시일 하한
  - 창보다 훨씬 전에 게시된 긴 반복을 빠뜨림

### D5. detail은 본문 하나만, 모든 읽기는 field 명시

- 결정: detail은 crawler가 정리한 markdown만 `contentMarkdown`으로 제공
  - 없으면 `null`, app은 게시판 page로 대체
  - 변환 품질은 crawler 담당
  - 모든 목록·detail 읽기는 inclusion projection으로 field 명시
  - crawler가 나중에 더한 field는 실수로 제공 안 됨

### D6. 공유 링크는 글 번호가 아닌 `shareCode`로

- 결정: detail의 `shareUrl`은 crawler가 저장한 `shareCode`로 생성
  - `GET /v2/notices/share/:code`는 detail과 같은 내용 제공
  - 글 번호 링크는 `GET /v2/notices/:sourceId/:articleNo/public`이 응답
  - `legacyShared` 공지는 전체, 나머지는 제목과 게시판 page 주소만
- 근거: `shareCode` 도입 전에 글 번호로 공유된 링크가 남아 있음
- 감수: `shareCode` 없는 공지는 detail 요청 실패, 깨진 링크 제공 없음
