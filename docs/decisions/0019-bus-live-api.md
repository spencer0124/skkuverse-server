# 0019. bus live API는 모든 출처의 도착과 차량을 한 모양으로 제공

- 문제: 옛 realtime 경로는 노선마다 모양이 달라 클라이언트가 출처별로 렌더링
- 결정: `GET /bus/live/:groupId`와 정류장 페이지가 종로·HSSC·셔틀을 한 도착·차량 모양으로 제공

| ID | 결정 |
| --- | --- |
| D1 | 시각은 instant, countdown 아님 |
| D2 | 한 모양, null은 지금 모름, capabilities는 늘 없음 |
| D3 | 모든 enum은 열림 |
| D4 | `stopsAway`는 위치가 아닌 정류장 수 |
| D5 | `stationIndex`가 key, `stopId`·`arsId`는 key 아님 |
| D6 | 버스마다 차량 객체 하나, 위치에 시계 둘 |
| D7 | 고리는 감김 |
| D8 | 운행 상태는 정류장 단위 |
| D9 | 도착은 정류장에서 태우는 순서 |
| D10 | 분 규칙은 클라이언트 몫 |
| D11 | 옛 realtime 경로는 응답 고정, deprecated 표시 |
| D12 | 정류장 페이지는 같은 모양의 경로 하나 |
| D13 | 저상 여부는 차량 단위, 행 하나로 결정 |
| D14 | 정류장의 버스는 떠날 때까지 `arriving`, 출발 countdown 없음 |
| D15 | 하차 전용은 정류장 속성, 이름 표식 아님 |
| D16 | 방면은 노선 속성, TOPIS 종점과 HSSC 등교·하교 |
| D17 | 남은 좌석은 차량 단위, GBIS 값, 신선할 때만 |

## 결정

### D1. 시각은 instant, countdown 아님

- 결정: 도착은 `expectedArrivalAt`·`expectedDepartureAt`·`scheduledArrivalAt`·`scheduledDepartureAt`과 `basis`
  - 각 시각은 `+09:00` instant나 null
  - `basis`: `provider`, `estimate`, `timetable`
  - 정류장의 승객은 출발, 하류 승객은 도착 시각 필요
  - live 도착의 `expectedDepartureAt`은 항상 null (D14)
  - 종로 시각은 TOPIS 예측 `mkTm` + `traTime`, 없으면 문구의 시각, 보정 없음
  - 시각 없는 운행 중 버스는 지어낸 시각 대신 `unknown`
- 근거: GTFS-Realtime `StopTimeEvent`, SIRI StopMonitoring 모두 도착·출발 두 쌍
- 기각: countdown
  - 서버를 떠나는 순간 틀림
- 기각: 불확실성 범위
  - 구간별 분산 합은 한도 아님, ADR 0018 D5

### D2. 한 모양, null은 지금 모름, capabilities는 늘 없음

- 결정: 모든 key 항상 존재, 출처가 지금 못 주는 값은 null
  - 빠진 key나 placeholder(`"0000"`, `"----"`) 없음
  - 출처가 늘 못 주는 값은 `/bus/config` group의 `capabilities`에 한 번
  - `capabilities`: `positionSource`(`gps`·`stopEvents`), `occupancy`, `plateNumber`, `lastBus`, `lowFloor`
  - 새 출처는 `capabilities`를 바꾸고 필드를 채움, 모양 불변

### D3. 모든 enum은 열림

- 결정: `status`, `basis`, 위치 `status`, `operation`, 정류장 페이지 항목 `kind`는 값 추가 가능
  - 모르는 도착 status는 `providerText`로 표시, 비면 생략
  - 모르는 `kind`의 정류장 페이지 항목은 생략
  - 공개 schema로 응답 전체를 닫힌 문서로 검증하지 않음

### D4. `stopsAway`는 위치가 아닌 정류장 수

- 결정: `stopsAway`는 이 정류장 전에 서는 정류장 수 + 1
  - `1`은 다음 정류장, `0`은 여기 서 있음
  - 아무도 타지 않는 위치(HSSC 혜화동로터리 2회 통과)는 세지 않음
  - 막 떠난 버스는 고리에서 한 바퀴 뒤, HSSC는 `waitingToDepart`
  - 종로는 TOPIS `staOrd − sectOrd`(`[N번째 전]`의 N) + 1, 곧 도착은 `1`
  - TOPIS가 세는 `…(미정차)` 통과 정류장은 제외
  - 위치가 정류장에 선 종로 버스는 위치로 `arriving`·`0` (D14)
    - TOPIS는 정류장에 선 버스를 그 정류장 행에서 뺌
- 근거: 2026-10-17 같은 순간 도착 행 1,032개 중 966개의 `sectOrd`가 위치 `sectOrd` + 1

### D5. `stationIndex`가 key, `stopId`·`arsId`는 key 아님

- 결정: `stationIndex`가 group 안 정류장 key
  - 한 정류장이 노선에 두 번, 정류장 없는 위치, 궤적의 위치 필요
  - `stopId`: 불투명, 모든 live 정류장에서 nullable
    - `/bus/config` 없이 정류장 페이지를 여는 값
    - alias를 해석, `bus-stops` push로 바뀔 수 있음, key나 클라이언트 유도 금지
  - `arsId`: 표시 전용, TOPIS 정류장 표지의 번호, HSSC는 null
  - HSSC 피드 `stop_no` 미사용, 같은 정류장이 노선마다 다름, `seq`만 안정
  - 정류장 canonical id는 9자리 전국 정류장 id
    - TOPIS `stId`, registry `topisId`, GBIS `stationId`와 같음
    - 국토교통부고시 제2021-200호 §14① 9자리, §14⑤ 재사용 금지, §15② 이름 변경에도 유지
  - `seoul-<arsId>`는 폐기하지 않는 legacy alias
    - 그 pole의 canonical 정류장으로 응답, 같은 `503`·`404`
    - stop area 구성원 이름으로 사용 가능
  - alias는 id를 폐기하지 않음, ADR 0022 D4
  - local stop은 pole을 TOPIS 정류장 id(`topisIds`)나 ARS 번호(`arsIds`)로 alias
    - TOPIS가 ARS 번호를 주지 않는 pole 존재 (7800 성균관대학교, `arsId` `0`)
  - alias는 현장에서 같은 pole로 확인한 쌍만, 가까운 두 정류장도 확인 전에는 별도 정류장
  - station의 `stopId`: 정류장 id를 alias한 local stop, 다음 ARS 번호 alias, 다음 canonical id
  - push는 두 번 alias된 정류장 id와 ARS 번호 거부
  - 목록에 없는 노선(`isListed: false`)은 local stop이 alias한 pole만 이름
    - 그 밖 station은 `stopId: null`, `GET /bus/stops`에 추가 없음
    - 그 pole의 alias는 journey dataset이 가리키는 동안 삭제 불가
  - `GET /bus/stops`와 제공 `stopId`는 canonical id만
  - catalog slug와 stop area id는 문자 포함, 숫자 id와 충돌 없음
- 근거: ARS 번호 `01013`이 종로2가와 수원 성균관대학교에 중복, `0`인 pole 존재, 재배정 발생

### D6. 버스마다 차량 객체 하나, 위치에 시계 둘

- 결정: 응답은 언급한 차량을 한 번씩 나열, 도착은 `vehicleId`로 가리킴
  - TOPIS가 정류장 행마다 승객 수 계산, 도착마다 복사하면 값이 어긋남
  - 막차는 버스 단위, 그 버스를 이름 댄 행 하나라도 막차면 막차
  - 그 버스를 가리키는 모든 도착이 call `isLastRun`에 같은 값 (ADR 0022 D2)
  - 위치 행 없이 도착에만 나온 차량은 `position: null`
  - 위치 `positionAt`은 출처가 본 시각, `checkedAt`은 서버가 마지막으로 가져온 시각
    - 정류장 이벤트 출처는 다음 정류장까지 마지막 이벤트 반복, `positionAt`이 몇 분 지남
    - 죽은 피드는 `checkedAt`에 보임
    - 클라이언트는 `checkedAt` 나이로 마커를 흐리게 고정, `positionAt`부터 궤적 외삽
  - group마다 `updatedAt`, poller의 마지막 쓰기 (종로는 더 오래된 key)
    - "버스 없음"과 "poller 정지" 구분
- 근거: 2026-10-22 종로08 곧 도착 행에 막차 문구 없음, 같은 버스의 다른 행에는 있음

### D7. 고리는 감김

- 결정: 궤적의 `s`는 station index + 구간 비율
  - HSSC `s`는 엔진의 정류장 시각에서 계산
  - `isLoop: true` group은 `s`가 마지막 index를 넘을 수 있음
  - 클라이언트는 `s mod stationCount`에 마커 표시
  - 마지막 정류장 뒤 구간은 정류장 0으로 이어짐
  - 종점이 반복되는 종로02는 고리 아님

### D8. 운행 상태는 정류장 단위

- 결정: 정류장 `operation`은 출처 기준 `ended`, `noData`, `running`
  - `ended`: 출처가 그 정류장 운행 끝 (TOPIS slot 전부 운행종료)
  - `noData`: 출처가 정보 없음 (정보없음)
  - group: 모든 정류장 `ended`면 `ended`, 하나라도 `running`이면 `running`, 그 밖 `noData`
  - HSSC는 신선한 버스가 있으면 정류장 `running`, 없으면 group `noData`
  - HSSC는 운행 시간 미공개, `ended` 없음
  - live 경로는 농구장 대기 버스를 15분 유지, 옛 경로는 3분
    - 하루 마지막 버스를 대기 중에 잃지 않음
- 근거: 농구장 대기 p90 846초, ADR 0018 D2

### D9. 도착은 정류장에서 태우는 순서

- 결정: 정류장 도착 정렬 순서
  - 정류장에 선 버스, 또는 자기 회차지에서 대기하는 버스
  - 다음은 예상 도착 순
  - 다음은 대기 뒤 버스의 `stopsAway` 순
  - 마지막은 한도 넘어 멈춘 HSSC 버스(`unknown`, ADR 0018 D6), 클라이언트가 생략
  - live 정류장당 최대 2개, 종로에 선 버스 다음 TOPIS 첫째·둘째 버스 (D14)
  - 정류장 페이지 timetable service당 운행 3개

### D10. 분 규칙은 클라이언트 몫

- 결정: 서버는 시각과 `meta.serverNow`만 제공
  - 클라이언트 시계 offset: 최근 응답 5개의 `serverNow − 수신 시각` 최댓값
  - 표시는 `max(1, round(remaining / 60))`분
  - 곧 도착: status `arriving`이거나 1분 미만 남음, 2분 늦을 때까지 유지
  - 그 뒤 다음 poll까지 도착 생략
  - `arriving`은 출처에서만, 서버 시계로 정하지 않음

### D11. 옛 realtime 경로는 응답 고정, deprecated 표시

- 결정: `GET /bus/realtime/data/:groupId` 응답 body를 byte 단위로 유지
  - characterization test가 고정
  - `Deprecation`(RFC 9745)과 `Link: rel="successor-version"` 응답
  - `/bus/config`는 realtime group의 `liveEndpoint` 제공, 설치 번들이 부르는 `dataEndpoint`는 그대로
  - 옛 경로 호출은 모두 이주 전 번들, 호출 수로 집계
    - 앱은 native 버전(`X-App-Version`)과 platform만 전송, OTA 번들 id 없음
    - 옛·새 번들이 native 버전 3.6.2 공유

### D12. 정류장 페이지는 같은 모양의 경로 하나

- 결정: `GET /bus/stops/:stopId/arrivals`는 realtime group마다 `live` 항목, 셔틀 service마다 `timetable` 항목
  - `live` 항목은 같은 저장 상태의 live 경로 정류장 항목 그대로
  - `live` 항목 `towards`: 정차하는 다음 정류장
  - `timetable` 운행은 `scheduled` 도착, `runDepartureAt` 포함
    - 정류장 시각 없는 운행도 정렬·표시
  - 운행은 정류장 시각이 지날 때까지 목록 유지
    - 시간표 시각이 있으면 그 시각
    - 없으면 최신 추정의 도착과 페이지에 보인 추정 중 늦은 쪽
    - 최신 추정: 만료 전 추정 중 가장 최근에 가져온 값, 제공 여부 무관
    - 둘 다 없으면 출발 시각
  - 페이지는 제공용 추정만 표시, 오래된 값은 시각으로 표시 안 함

### D13. 저상 여부는 차량 단위, 행 하나로 결정

- 결정: 차량 `isLowFloor`는 TOPIS `busType` 1이면 true, 0이면 false, 그 밖 null
  - 굴절(2)은 바닥 높이 정보 없음
  - 빠지거나 문서에 없는 코드는 추측 없이 null
  - 버스 속성, 도착에 반복 없음
  - 결정 행: 위치가 있으면 위치 행, 없으면 번호판을 준 도착 행(가장 가까운 앞)
  - 결정 행이 비어도 다른 행 안 봄, 한 버스에 답 하나
  - 옛 poller가 쓴 행은 유형 없음, 배포 중 null, 오류 아님
  - `capabilities.lowFloor`: HSSC false, 종로 true

### D14. 정류장의 버스는 떠날 때까지 `arriving`, 출발 countdown 없음

- 결정: live 도착에 `atStop` status와 출발 시각 없음 (owner, 서울 BIS 정류장 안내 기준)
  - 승객은 "정류장에 서 있음"과 "곧 도착" 구분 불필요
  - 정류장의 버스는 떠날 때까지 `arriving`, `stopsAway: 0`
  - 떠남: HSSC `LEFT`, 종로 위치가 정류장을 지남
  - `expectedArrivalAt`은 `arriving`일 때 값 (null이나 지금 이전 시각)
  - 모든 live 도착의 `expectedDepartureAt`은 null
  - 종로: 위치가 정류장 k에 선 버스(기점 대기 아님)는 k의 첫 도착, `arriving`·`0`
    - TOPIS가 k 행에서 뺐든 남겼든 같음, 나머지 slot이 최대 2개까지 뒤따름
    - `providerText`는 그 버스를 이름 댄 k 행의 문구, 없으면 null
  - `waitingToDepart` 유지: HSSC 농구장 대기(3–14분)와 그 뒤 버스, 종로 기점 출발대기
    - 몇 분짜리 대기를 곧 도착으로 읽으면 안 됨
  - 변화 없음: `enRoute`, `unknown`, timetable `scheduled`와 두 출발 시각, 차량 위치 `status`
  - 도착 `status` enum에 `atStop` 없음, 열린 enum (D3)
- 근거: HSSC 정차 추정은 중앙값, 절반은 표시 시각 전에 출발, TOPIS는 출발 시각 없음

### D15. 하차 전용은 정류장 속성, 이름 표식 아님

- 결정: 하차 전용은 클라이언트가 읽는 데이터, 문구 파싱 아님 (owner)
  - `bus-stops`는 HSSC 위치별 선택 필드 `isAlightOnly` 저장, 없으면 false
  - 정류장 없는 위치는 하차 전용 불가, push와 read에서 schema 거부
  - `/bus/config`는 realtime 정류장마다 `isAlightOnly` 한 번, `isPassThrough` 바로 뒤
  - 종로 `isAlightOnly`는 항상 false
  - 정류장 페이지 live 항목은 `action`(`board`·`alight`), timetable 항목과 같은 필드
  - live 경로 정류장에는 없음, 고정 속성은 `/bus/config`에 한 번
    - poll마다 반복하면 노선을 그린 config와 어긋날 수 있는 둘째 출처
  - live 항목 `towards`는 다음 정류장의 catalog 이름(요청 언어), 노선 행 이름 아님
- 근거: 하교 방향 올림픽기념국민생활관·혜화동우체국은 하차만, 이름의 `[하차전용]`만 표시

### D16. 방면은 노선 속성, TOPIS 종점과 HSSC 등교·하교

- 결정: `/bus/config` realtime 화면마다 `directions`와 정류장별 `directionId` (owner)
  - `directions`: `[{ id, label, fromIndex, toIndex }]`
  - 노선 순서, 연속 station index
  - live 경로는 반복 없음 (D15)
  - 종로: TOPIS `getStaionByRoute`의 정류장별 `direction`, ADR 0014 D8
    - 회차 다음 정류장(`transYn: Y`)에서 전환, NAVER 방면 탭과 일치
    - sequence와 TOPIS id로 registry 정류장에 조인, 위치만으로 조인 없음
    - 두 저장소가 어긋난 정류장, 저장된 선 없는 노선은 `directionId: null`
    - 라벨이 방면마다 한 블록을 이루지 않으면 방면 없음
  - 종로 방면 `id`: 향하는 종점의 TOPIS 정류장 id
    - 다음 방면의 첫 정류장, 마지막 방면은 노선의 첫 정류장
    - TOPIS 문구는 장소 이름(`종각역YMCA`), id는 노선에서 유도
  - HSSC: 피드에 방면 없음, 코드(`HSSC_DIRECTIONS`)에 고정
    - 하교(`fromCampus`) 위치 0–5, 농구장에서 첫 로터리 통과까지
    - 등교(`toCampus`) 위치 6–10, 혜화역 1번출구에서 600주년기념관까지
  - 라벨은 요청 언어로 서버가 생성
    - 종로 `<terminal> 방면`, `To <terminal>`, `<terminal> 方向`, 종점 이름은 TOPIS 한국어
    - HSSC 하교/등교, From campus/To campus, 放学/上学
  - 정류장 페이지 live 항목은 `towards` 옆 `direction: { id, label } | null`
- 근거: NAVER Map이 노선 방면을 탭으로 표시 (종로07 이화사거리·성균관대운동장 방면)
- 기각: registry 회차 정류장만으로 분할
  - 전환 위치는 같지만 종점 이름 없음
- 기각: 노선별 수동 라벨
  - TOPIS와 어긋나는 둘째 출처

### D17. 남은 좌석은 차량 단위, GBIS 값, 신선할 때만

- 결정: 차량 `seatsLeft`는 0 이상 정수나 null, `occupancy` 바로 뒤
  - 별도 key, `occupancy`는 혼잡 단계 필수, 좌석 수는 단계 아님
  - 출처: GBIS `buslocationservice/v2/getBusLocationListv2`의 버스별 `remainSeatCnt`
  - `vehId`로 조인, TOPIS가 같은 버스에 주는 id
  - `getBusArrivalItemv2`와 달리 라벨 밀림 없음
  - 음수는 GBIS 가이드상 정보 없음, null
  - poller `gbis-seats-7800`(스위치 `GBIS`)가 `SERVICE_WINDOW_*` 동안 `POLL_INTERVAL_MS`마다 요청
  - api는 가져온 지 `MAX_SEATS_AGE_MS` 안의 답만 제공
    - tick 1회 실패는 좌석 유지, 2회 연속 실패는 null
  - GBIS 장애와 `bus.gbis.quota_exceeded`는 좌석만 null, 도착·위치는 TOPIS
  - 파싱 안 되는 버스 행은 tick 전체 거부, 부분 답 제공 없음
  - `bus_seats` 읽기 실패는 좌석 없이 응답, `bus.gbis.read_failed`는 분당 최대 1회
  - null: 종로·HSSC 전부, GBIS가 이름 대지 않은 7800 버스, 신선한 답 없는 7800 버스
  - null은 만석 아님, 만석은 `0`
  - poller가 노선당 `bus_seats` 문서 하나에 쓰고 api가 읽음, ADR 0012
    - `bus_cache` key는 쓰기 60초 뒤부터 읽기에서 없는 값, `POLL_INTERVAL_MS` tick보다 짧음
      - 삭제는 TTL index가 뒤따름, 읽기는 삭제를 기다리지 않음
  - 7800은 `/bus/config`에 없음, `capabilities.seats` 미제공
  - 클라이언트는 `seatsLeft`가 숫자일 때만 좌석 표시
  - 추가 key, 모든 key 존재 규칙(D2) 유지
- 근거: 2026-10-24 GBIS가 이름 댄 14대 중 13대가 TOPIS `vehId`와 일치
- 기각: 번호판으로 조인
  - id가 이미 일치
