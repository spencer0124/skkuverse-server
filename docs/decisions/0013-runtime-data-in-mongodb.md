# 0013. runtime data는 MongoDB dataset, `npm run data`만 씀

- 문제: 편집·reference data가 commit된 JSON, 편집마다 PR과 배포, 잘못된 편집이 모든 replica boot 실패
- 결정: content DB의 dataset으로 이전, server의 compile된 코드로 push 검사, 정한 한도 안에 모든 replica가 읽음

| ID | 결정 |
| --- | --- |
| D1 | dataset이 source of truth |
| D2 | identity는 코드에 |
| D3 | 도구만 writer |
| D4 | 모든 version 보관, push는 기준 revision 명시 |
| D5 | 검증은 server의 compile된 코드, 참조는 dataset마다 선언 |
| D6 | read 계약 |
| D7 | schema 강화나 identity 제거 전 `check --prod` |
| D8 | 코드에 남는 것 |

## 결정

### D1. dataset이 source of truth

- 결정: dataset은 content DB `datasets` collection의 문서 하나
  - `{ _id: <dataset>, revision, data, updatedAt, updatedBy }`
  - `data`는 server schema가 parse하는 그대로
  - DB 이름은 `MONGO_CONTENT_DB_NAME`, scope `all`, `_dev`·`_test` suffix
  - 통째로 읽고, 한 단위로 편집하고, 1 MB보다 훨씬 작으면 문서 하나
- 결정: 개체 단위로 읽거나 쓰는 dataset, 너무 큰 dataset은 parted
  - `datasets` 문서는 header, `data`는 part manifest
  - manifest는 part마다 key와 내용 파생 id
  - part는 불변 `dataset_parts` 문서 하나, `_id`로 읽음
- 결정: module별 DB 아닌 content DB 하나
  - ui, app-config는 자기 DB 없음
  - 이력 하나, cross-dataset 참조를 해석하는 곳 하나
- 결정: 같은 종류 item 묶음은 배열을 담은 dataset 하나 (`map-layer-sets`)
- 결정: SKKU 휴일은 `skku-rest-days` dataset, `bus_overrides` 문서 아님
  - override는 service 하나의 정확한 날짜, `(serviceId, date)` unique
  - 휴일은 공휴일과 같은 순위, override보다 아래
- 결정: 저장한 dataset의 사본은 저장소에 없음
  - commit 파일 없음, image 안 fallback 없음
- 기각: poller의 hot collection이 있는 기존 bus DB
  - hot collection과 편집 데이터 혼재
- 기각: revision별 part id
  - revision마다 모든 part 재기록
- 기각: GridFS나 blob 하나
  - table 하나만 읽거나 parse 불가

### D2. identity는 코드에

- 결정: 코드가 분기하는 identity는 코드에 둠
  - route id, service id, enum, UI label 번역, hash-locked notice contract 파일
  - first-party origin과 그 소유자
  - push는 origin 소유자와 일치 필수, 불일치 read는 log
- 결정: dataset은 identity를 이름으로 참조하는 데이터만, identity 자체 금지
- 결정: dataset별 경계
  - mini app: registry는 `miniapps` dataset
  - ui dataset의 mini app 참조는 push 대상 DB의 사본으로 해석
  - subway: 노선, 역, 승강장과 그 이름·색·marker는 코드
  - subway: 승강장 방향과 이웃 역은 `subway-topology`
  - subway: 역 camera 지점은 `subway-station-coords`
  - Jongno: route id는 코드
  - Jongno: route 속성(색, icon, 갱신 주기, 좌석 수, 환승 노선)은 `jongro-route-attributes`
  - bus lane: 전략과 운영 시간은 코드, 실행마다 추정 model을 정함
  - bus lane: corridor geometry는 `bus-lane-corridor`
  - 정류장: TOPIS pole id(`seoul-<arsId>`)는 읽을 때 Jongno registry에서 파생, 저장 안 함
  - 정류장: 로컬 정류장, shuttle 순서, HSSC 노선 label과 정류장 id는 `bus-stops`
  - HSSC 노선의 위치 수, upstream 이름 매칭, 회차는 코드
  - HSSC poller가 그 값으로 버스 배치, `bus-stops` 노선은 위치 수와 일치
  - HSSC route line: GPS로 잰 loop는 `hssc-route-line` (ADR 0018 D9)
  - HSSC route line의 layer, 색, 이름은 코드

### D3. 도구만 writer

- 결정: `npm run data`가 content DB의 유일한 writer
  - server는 읽기만, admin API·app 편집 없음
  - 기본 대상 `_dev`, `--prod`일 때만 production
  - DB와 diff 출력, production 쓰기 전 확인
  - 다른 대상에서 pull한 작업 파일 거부
  - `MONGO_URL` 출력 없음
- 결정: generator는 pull한 작업 폴더에 파일만 씀, MongoDB 직접 쓰기 금지
  - 직접 쓰면 schema 재서술, 이력·낙관적 검사·production 확인 우회
  - 직접 쓰면 `MONGO_URL`과 driver 필요

### D4. 모든 version 보관, push는 기준 revision 명시

- 결정: push, rollback, copy마다 저장한 version을 `dataset_revisions`에 기록
  - 최근 `RETAINED_REVISIONS`개 보관, 현재 revision은 prune 대상 아님
  - 보관한 revision이 가리키는 part는 유지, rollback이 모든 part 복원
  - rollback은 옛 data를 새 revision으로 저장, 이력 재작성 없음
- 결정: push는 pull 시점 revision을 명시
  - dataset이 그 revision일 때만 조건부 update 한 번
  - 아니면 쓰기 없음, 현재 revision 보유자 보고
  - dataset을 이력보다 먼저 씀, 이긴 쪽만 이력 기록
  - 이력 없는 현재 revision을 본 run이 그 revision 먼저 기록
- 기각: transaction
  - round-trip 테스트의 standalone `mongod`에 replica set 필요

### D5. 검증은 server의 compile된 코드, 참조는 dataset마다 선언

- 결정: 도구는 같은 checkout에서 먼저 build한 `dist` 위에서 실행
  - server가 parse하는 zod schema와 같은 순수 `.rules` 함수로 push 검사
  - 사본 검증기 금지
- 결정: dataset catalog entry마다 선언
  - schema, schema로 담을 수 없는 issue
  - 참조하는 identity와 보유한 identity
  - content DB 밖에서 검사에 읽는 collection
  - 밖의 collection은 push 대상 환경에서만 읽음
  - 예: `bus-stops` push는 그 환경의 `bus_schedules`를 읽어 순서와 시간표 대조
- 결정: push는 선언한 검사 전부와 그 dataset을 참조하는 모든 저장 dataset의 참조 검사
  - issue 하나면 거부
- 결정: `check`는 저장 데이터에 같은 검사, 쓰기 없음
- 결정: 도구 진입점은 `dist` 위의 CommonJS script
- 기각: `src/`의 TypeScript 진입점
  - 역할 파일 아님, `console`·`require()` 금지 위반, image에 포함
- 기각: `tsx`, `ts-node`
  - 새 의존성
- 기각: `contracts:export`처럼 Jest 안에서 실행
  - network guard가 원격 DB 거부

### D6. read 계약

- 결정: dataset의 모든 reader는 읽는 모든 role에서 같은 계약 (poller 포함)
- 결정: 신선도 한도는 `DATASET_CACHE_TTL_MS`(60초) TTL의 cached loader
  - `serveStale: "on-reload-failure"`
  - DB가 응답하는 동안 모든 replica가 1분 안에 push 반영
- 결정: 정상 read 뒤 reload 실패는 `DATASET_STALE_WINDOW_MS`(24시간) 동안 마지막 정상 값
  - `cache.reload_failed` log
  - 하루 지난 편집 데이터도 제공 가능, 503은 화면 전체 손실
- 결정: 정상 값이 없으면 빈 값 아닌 unavailable
  - dataset 없음, read 실패는 error body와 503, `Cache-Control` 없음
  - 빈 값, commit된 값 제공 금지
  - module 문서가 dataset 없는 응답을 정의하면 그 응답 제공, error log
  - 예: `/map/config`는 festival layer set 없이 base map 제공
- 결정: 잘못된 문서는 제공 안 함
  - repository가 dataset schema로 parse
  - 실패 문서는 revision, issue와 함께 error log
  - window 안 마지막 정상 값 제공
- 결정: 끊긴 참조는 제외
  - 참조가 해석 안 되는 item은 빼고 revision마다 1회 log
  - 나머지는 200으로 제공
- 결정: 파생 cache는 한도를 지키거나 자기 한도 명시
  - dataset 파생 cache는 dataset revision을 key로 사용
  - 아니면 module 문서 Invariants에 더 긴 한도 명시
  - cached ETag는 body가 쓰는 모든 dataset의 revision을 key로, 또는 body에서 계산
  - 안 읽는 dataset의 push는 그 route ETag 불변

### D7. schema 강화나 identity 제거 전 `check --prod`

- 결정: dataset schema를 조이거나 dataset이 참조할 identity를 지우는 변경은 merge 전 검사
  - 새 checkout에서 `npm run data -- check --prod`
  - issue가 나오면 고친 dataset을 먼저 push
- 근거: 배포가 모든 replica를 빈 cache로 재시작, stale window가 새 코드가 거부한 schema를 못 덮음
- 감수: 수동 검사

### D8. 코드에 남는 것

- 결정: 코드에 남는 것
  - D2의 identity
  - schema, rules, reader
  - response shape (`.wire`)
  - 다른 저장소가 쓰는 데이터, shape는 writer 소유 (ADR 0010 D13)
  - poller가 upstream에서 가져와 쓰는 데이터는 poller 소유 (ADR 0012 D1)
