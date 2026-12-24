# 0012. poller가 쓰고 api replica는 읽음

- 문제: role이 poller timer만 나눔, api가 boot에서 쓰고 poller key를 요구, local과 production 응답 차이
- 결정: role마다 upstream 호출, MongoDB 쓰기, 필수 config, 신선도 한도를 고정

| ID | 결정 |
| --- | --- |
| D1 | poller가 쓰고 api replica는 읽음 |
| D2 | api의 upstream 호출은 처리 중인 요청을 위한 것만 |
| D3 | api는 boot에서 쓰지 않음 |
| D4 | 필수 config는 role을 따름 |
| D5 | runtime switch는 writer만 끔 |
| D6 | 신선도는 TTL로, process 간 신호 없음 |
| D7 | poller 장애는 tick이 아닌 상태 변화로 보고 |
| D8 | development는 밖으로 나가는 호출을 기본으로 끔 |

## 결정

### D1. poller가 쓰고 api replica는 읽음

- 결정: poller를 돌리는 process(`poller`, `combined`)만 upstream data API 호출과 MongoDB 쓰기
  - api replica는 cache를 거쳐 MongoDB만 읽음
  - api replica는 boot와 serving 중 upstream data API 호출 없음
  - script와 다른 저장소(skkuverse-crawler)도 writer
- 결정: client에 주는 read는 MongoDB에서만
  - 같은 process poller의 메모리 값 사용 금지
  - `combined`와 `api`가 같은 저장 데이터에 같은 응답
  - tick 사이 poller 상태는 메모리, client에는 쓴 값으로만 도달
- 근거: `api-role-boot` 테스트가 api boot의 upstream fetch 0회 고정
- 감수: poller는 하나라는 가정
  - daily cap, registry pending count, shuttle 추정 동결이 의존
  - poller 2개는 leader election 선행 필요

### D2. api의 upstream 호출은 처리 중인 요청을 위한 것만

- 결정: api replica는 처리 중인 요청을 위해서만 upstream 호출
  - notice 첨부 proxy
  - notice dispatch와 mini-app push의 FCM Cloud Function
  - Firebase ID token 검증
- 결정: 그 밖의 upstream 호출은 poller

### D3. api는 boot에서 쓰지 않음

- 결정: api replica는 boot 중 insert, update, delete 없음
  - index와 collection 생성 없음 (`api-role-boot`)
  - `ensureIndexesAtBoot`는 poller가 도는 곳에서만
- 결정: api의 read·write가 의존하는 새 index는 그 코드보다 한 배포 먼저 출하
  - 배포 중 새 api replica가 옛 poller와 공존
- 결정: 문서가 있어야 제공 가능한 collection은 writer가 채움, commit한 snapshot 금지
  - Jongro poller가 빠진 registry route를 TOPIS에서 bootstrap
  - 매일 route-line sync가 빠진 line 작성
- 감수: 새 `_dev`·`_test` DB는 모든 Jongro route bootstrap 전까지 bus config 없음
  - bootstrap은 버스 운행 필요, 밤에는 아침까지 대기
  - `/bus/config`와 ui transit route는 마지막 route 저장 전까지 503
- 감수: index는 poller boot 뒤에만 존재
- 기각: index DDL용 별도 `ROLE=migrate` job
  - poller가 어차피 하는 idempotent `createIndex`에 배포 단계 추가
- 기각: 모든 role이 boot에서 Jongro registry와 route line seed
  - poller는 모든 배포에 포함

### D4. 필수 config는 role을 따름

- 결정: 필수 값마다 필요한 role scope 지정
  - `poller`: poller만 쓰는 upstream key
  - `api`: serving만 쓰는 값 (NAVER map style, 내부 dispatch token, notice 시작일)
  - `all`: 둘 다 (MongoDB, FCM function)
- 결정: process는 boot에서 자기 role의 빠진 값을 모두 이름과 함께 exit
  - 다른 role의 값은 무시
- 결정: 요구하지 않는 role에서 읽은 값은 첫 read에서 throw
  - 잘못된 scope가 URL 속 `undefined` 대신 크게 실패
  - 그런 값을 담은 `config` section의 spread 금지
  - spread는 모든 getter를 읽어 그 값이 없는 role에서 throw
- 결정: scope는 값의 존재 여부 아닌 boot 필수 조건

### D5. runtime switch는 writer만 끔

- 결정: poller를 끄는 switch(`SUBWAY`, `SHUTTLE_ETA`, `GBIS`)는 upstream 호출과 쓰기만 중단
  - api replica의 read는 그대로
  - 새로 쓴 값이 없으면 각 read의 missing data 규칙대로 제공
- 결정: upstream 비용 없이 자기 환경 DB에만 쓰는 poller는 switch 없음
  - mini-app manifest poller는 development에서도 production origin 조회
  - mini app에는 development origin 없음

### D6. 신선도는 TTL로, process 간 신호 없음

- 결정: 다른 process의 쓰기는 cache entry 만료 때 보임
  - writer의 알림, reader 재시작 없음
  - writer는 쓴 뒤 자기 process cache를 비울 수 있음
- 결정: cache의 지연 한도
  - stale window 없음 또는 `serveStale: "on-reload-failure"`: TTL
  - TTL이 지나면 read가 만료 값 대신 reload를 기다림
  - 기본 mode(reload 중에도 stale 제공): TTL + reload 1회
  - 위에 얹은 cache는 자기 TTL을 더함
  - 이 결정을 인용한 reader spec이 한도 고정
- 결정: DB 장애에도 살아야 할 reference data는 reload 실패에만 stale window
  - bus 시간표와 override, 저장된 공휴일, route line, dataset, mini-app manifest
  - 마지막 정상 값 제공, `cache.reload_failed` log
- 감수: DB 불통 중 TTL마다 첫 read가 `serverSelectionTimeoutMS`까지 지연
- 감수: 짧은 TTL만큼 DB read 증가
- 기각: reader가 poll하는 공유 version 문서
  - script 포함 모든 writer가 version을 올려야 함

### D7. poller 장애는 tick이 아닌 상태 변화로 보고

- 결정: poller는 resolve나 reject만 하고 registry가 연속 실패로 장애를 선언
  - 장애 구간마다 Sentry Issue 1건, 나머지 tick은 로그만
  - 다음 tick이 회복하는 단발 timeout은 장애 아님
- 결정: `error` 로그 줄은 Sentry Issue가 되지 않음
  - 예상 밖 오류, poller 장애, 실패한 boot, 죽는 process만 Issue
  - 예외: 제공 값이 틀려지는 ADR 0010 D2의 `bus_overrides`, 거부된 셔틀 학기 버전
- 결정: heartbeat는 주기 1분 미만 poller의 장애에만 보류
- 근거: 실패한 tick마다 Issue면 upstream 장애 하나가 tick 수만큼 event
- 기각: 느린 poller의 장애에도 heartbeat 보류
  - 긴 주기 내내 빠른 poller의 장애를 가림

### D8. development는 밖으로 나가는 호출을 기본으로 끔

- 결정: push와 유료·할당량 upstream 호출의 switch 기본값은 development에서 off
  - `PUSH_DELIVERY=live`는 development에서 boot 거부
  - 버스 poller는 계속 실행, 버스 route가 그 poller가 쓴 값을 제공
- 결정: production에서 switch는 밖으로 나가는 호출을 줄이는 방향으로만 변경
  - `CACHE=off`는 production에서 boot 거부
- 근거: 로컬 서버도 실제 기기에 push를 보내고 공유 할당량을 쓸 수 있음
- 근거: development의 `CACHE=off`는 `_dev` 변경을 다음 요청에 보여 줌
- 감수: `PUSH_DELIVERY=suppressed`는 push를 미루지 않고 버림
  - notice는 보낸 것으로 기록되어 나중에도 보내지 않음
