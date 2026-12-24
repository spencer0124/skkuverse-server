# 0022. 정류장의 차량은 call 하나, 길찾기 여정은 그 call로 구성

- 문제: 버스, 셔틀, 지하철이 "정류장에 오는 차량"을 서로 다른 모양으로 서빙
- 결정: 모든 수단이 같은 call을 서빙하고, 여정의 ride leg도 그 call로 구성

| ID | 결정 |
| --- | --- |
| D1 | 두 층: call, 그 위의 journey |
| D2 | call은 공유 계층에 한 번 선언 |
| D3 | 세 도착판이 call을 서빙 |
| D4 | 장소는 `{ kind, id, name, coords, platformId, action }` |
| D5 | leg는 공통 base 위에 kind별 필드 |
| D6 | 생산자는 공유 interface 뒤의 door |
| D7 | PoC는 두 캠퍼스 정문 사이 옵션 4개 |
| D8 | 지하철의 다음 운행일 첫차는 운행일마다 한 번 읽음 |

## 결정

### D1. 두 층: call, 그 위의 journey

- 결정: call은 한 운행의 한 정류장 방문
  - journey route는 option을 담음
  - option은 leg를 담음
  - ride leg는 line, board call, alight call
  - 도착판과 ride leg가 같은 call 타입, mapper 하나
- 근거: Transmodel, OJP, MOTIS, OTP가 도착판과 여정에 같은 call 사용

### D2. call은 공유 계층에 한 번 선언

- 결정: call wire(zod)와 도메인 쌍을 공유 계층에 한 번 선언
  - 공유 코드는 기능 모듈을 import하지 않음
  - 버스 wire가 이 call을 사용
  - 시각: countdown 아닌 instant
    - `+09:00`, 초 단위(`toKstInstant`), 지하철도 `Z`·밀리초 없음
    - 클라이언트는 `meta.serverNow` 기준으로 계산 (ADR 0019 D1, D10)
  - scheduled와 expected를 나란히
    - 생산자는 아는 scheduled 쌍을 항상 채움
    - 지하철은 열차마다 시간표 시각 유지
    - live call은 출발 instant 없음 (ADR 0019 D14)
  - `basis`: 어휘 하나, 항상 존재
    - `provider` 상류 예측, `estimate` 이 서버 추정, `timetable` 공표 시간표
    - 지하철 `live`, `estimated`, `scheduled`는 각각 위 세 값
  - `stopsAway`: 모든 수단에 ADR 0019 D4 정의
    - 이 정류장 전 정차역 수 + 1, 1은 접근 중, 0은 정차 중
    - 지하철, 상류 승강장 `i`에 접근 중이면 `i + 2`
    - 지하철, 상류 승강장 `i`에 도착·출발 후 `i + 1`
    - 열차 자기 시간표 행이 통과하는 승강장은 세지 않음
    - 추적 범위 밖 열차는 null, 시각은 제공
  - `runId`: 한 운행일, 한 시간표 revision 안에서 안정
    - 버스 시간표 운행: `serviceId|routeType|date|HH:mm`
    - 지하철: `<line>/<serviceDate>/<trainNo>`, 번호는 항상 시간표의 번호
    - TOPIS 실시간: null, 대신 `vehicleId`
    - 클라이언트는 비교만 함, 파싱 금지
    - push 검사: 버스 시간표 `(routeType, time)`은 하루 안에서 유일
    - push 검사: 지하철 열차 번호는 노선·운행일 유형 안에서 유일
  - 막차 표시는 `isLastRun` 한 곳
    - 도착판: 이 정류장에서 그 노선·방향의 마지막 운행
    - ride leg의 board: alight 정류장까지 가는 마지막 운행
    - 차량에 `isLastBus` 없음
  - `isFirstRun`: 지하철 첫 열차, 버스 시간표의 그날 첫 운행
  - `isExpress`: 버스는 null
  - call의 시각: 다음 중 첫 non-null
    - expected 출발, scheduled 출발, expected 도착, scheduled 도착
  - 차량: `vehicleId`로 참조하는 별도 객체 (ADR 0019 D6)
    - 수단 중립 차량(`id`, `occupancy`, `seatsLeft`, `isLowFloor`)은 공유 계층
    - 버스 wire가 `plateNumber`, `position`, `trajectory`로 확장
    - 모름은 null, `false`나 `0` 아님
- 근거: SIRI 2.1, 예측 누락이 "정시"와 "무한 지연" 양쪽으로 읽힘

### D3. 세 도착판이 call을 서빙

- 결정: 다음 세 도착판은 call을 서빙
  - `/bus/live/:groupId`
  - `/bus/stops/:stopId/arrivals`, live 항목과 시간표 항목 모두
  - `/subway/stations/:stationId/arrivals`
  - 지하철은 call에 `trainNo`와 이웃 역 추가
  - 지하철 `generatedAt`은 `+09:00`
  - `/bus/config`, `/bus/stops`는 추가만 허용

### D4. 장소는 `{ kind, id, name, coords, platformId, action }`

- 결정: 장소 모양은 `{ kind, id, name, coords, platformId, action }`
  - `kind`: 열린 목록
    - `bus_stop`, `bus_stop_area`, `subway_station`
    - `skku_building`, `point`
  - `id`: 소유 카탈로그의 id 그대로, `point`만 null
  - `platformId`: 타거나 내리는 지하철 승강장(KRIC)
  - `action`: 탭 대상 link action, 탭 불가면 null
  - `coords`: `{ lat, lng }` 필수
    - 좌표로 풀리지 않는 인용 장소는 journey 데이터셋이 거부
  - kind 어휘는 link kind 하나
    - 서버 미러는 `PUSH_PLACE_KINDS`, eventmap `PLACE_KINDS`와 무관
    - kind는 snake_case, link 문법 `^(?:([a-z0-9_]+):)?([a-z0-9-]+)$`이 소문자
    - 다른 enum은 camelCase
    - id 있는 장소의 문자열 형식은 `<kind>:<id>`
    - 새 kind는 클라이언트가 라우팅한 뒤에 push·link 목록에 추가
    - journey wire는 두 목록을 거치지 않음
  - id는 카탈로그마다 자기 id
    - 버스: `bus-stops` slug 또는 9자리 국가 정류소 id(`100900075`)
    - `seoul-<ARS>` id는 국가 id로 풀리는 legacy alias (ADR 0019 D5)
    - 지하철 slug, SKKU 건물 `_id` 문자열
    - 모든 장소 id는 `[a-z0-9-]{1,128}`
    - KRIC 승강장 id는 대문자, id가 아닌 속성
  - 두 번째 id 계층 없음
    - alias는 id를 은퇴시키지 않음 (ADR 0019 D5)
    - 예외: 목록에 없는 노선의 정류장은 alias로만 존재
    - journey 데이터셋이 그 정류장을 쓰는 동안 그 alias 삭제 불가
    - journey 응답은 계획 시점의 id 인용, 저장하지 않음
    - journey 데이터셋은 push 때와 읽을 때 정류장 색인으로 참조 확인
    - 정류장 색인은 TOPIS registry와 route-path 컬렉션을 읽음
  - stop area: GTFS `parent_station`, 이름은 Transmodel `StopArea`
    - 버스 모듈에서 "station"은 노선 색인의 정류장
    - `bus-stops`의 선택 필드 `stopAreas: [{ id, name, stopIds }]`
    - 구성원은 area에 나열, TOPIS 정류장에는 부모를 둘 카탈로그 항목 없음
    - area 좌표는 구성원에서 계산
    - push 검사: 구성원 해석, 정류장당 area 최대 1개
    - push 검사: 구성원 2개 이상, 각자 중심에서 150 m 이내
    - push 검사: area id와 정류장 id 겹침 없음
    - 런타임에 TOPIS가 뺀 구성원은 경고
    - `/bus/stops` 항목과 정류장 페이지 `stop`에 `stopAreaId`
    - area는 장소 선택용, 페이지와 핀은 정류장마다 하나
  - leg와 option이 인용하는 장소
    - ride leg의 from·to: board·alight 장소
    - ride leg 장소: `bus_stop`, 또는 `platformId` 있는 `subway_station`
    - option의 from·to: `bus_stop_area`, `skku_building`, `point`
    - 정문: 인사캠 `skku_building:1`, 자과캠 `skku_building:7`
    - `point`는 사용자 위치만, 문자열 형식 없음, 저장 안 함
  - 여정이 타고 내리는 지하철역은 모두 서비스 역
    - 폴링, 목록, 탭 가능, 그 역의 모든 노선 포함
    - 예: 사당(2·4호선), 금정(1·4호선), 종로5가(1호선)
    - 도착판은 방향마다 3대

### D5. leg는 공통 base 위에 kind별 필드

- 결정: 모든 leg는 공통 base, ride leg는 call 기반 필드 추가
  - base: `kind`, `mode`, `from`, `to`, `startAt`, `endAt`, `basis`
  - base: `durationSec`, `distanceM`, 서버가 만든 `label`, `icon`, `color`
  - `kind`: 열린 enum, `ride`, `walk`, `transfer`
  - `mode`: 열린 enum, `shuttle`, `bus`, `expressBus`, `subway`, `walk`
  - 모르는 kind는 base로 일반 행
  - 모르는 mode·icon은 일반 아이콘, 모르는 필드는 무시
  - ride leg 추가: `line { id, name }`, `board`, `alight`, `waitSec`
  - `vehicles`: call의 `vehicleId`로 찾는 차량
  - `observedAt`: 출처 문서의 쓰기 시각
  - `later`: 그 다음 탈 수 있는 call 최대 2개
    - 목록에 있는 call만, 예측 차량 너머 headway 추정 없음
  - `upcoming`: 계획 시점부터 board 정류장의 다음 call 최대 2개
    - board 시각(`toBoardTime`)이 now 이후인 첫 call들, board 순서
    - 환승 margin 없음
    - 만석 차량 건너뜀, 좌석 모름은 탑승 가능
    - headway 추정 없음, 목록이 비면 `upcoming`도 비움
    - 각 call의 차량은 `vehicles`에 포함
  - ride leg 시각
    - `startAt`: board call 시각, D2 순서(출발 먼저)
    - `endAt`: alight call 도착 먼저, 없으면 출발
    - option `arriveAt`과 다음 leg 시작도 도착 기준
    - 도착판의 call 자체는 그대로
    - board 시각: board call 시각과 expected 도착 중 늦은 쪽(`toBoardTime`)
    - live 지하철 call은 시간표 출발과 expected 도착을 함께 가짐
    - ride `basis`: 두 call 중 약한 쪽, 약한 순 timetable, provider, estimate
  - `stops`: board와 alight 사이 지나는 장소
    - 진행 순서, 양 끝 제외, 항목은 `{ place }`, 시각 없음
    - 저장된 데이터에서 cached read로 구성
    - 버스: 두 정류장 사이 노선 순서, 순환은 board 뒤 가장 가까운 alight
    - 버스: TOPIS가 `(미정차)`로 표시한 역 제외, 7800은 서지 않음
    - 카탈로그 정류장은 카탈로그 id와 action 유지
    - 목록에 없는 노선의 정류장: 정류소 id, TOPIS 이름, 노선 좌표, action 없음
    - 셔틀: leg를 운행하는 모든 route type이 같은 정류장에 설 때만
    - 좌표 없는 정류장이 하나라도 있으면 null, 부분 목록 없음
    - 지하철: 탄 열차의 시간표 행 정차역, 급행은 정차역만
    - 두 서비스 역 사이 역은 `subway-topology` 이웃, id와 좌표, action 없음
    - 이웃은 모든 언어로 이름, 이름 없는 이웃은 push 거부
  - walk leg: 선택 `path`, 근거는 데이터셋에
  - option: `id`, `name`, `mode`, `status`, `reason`, `nextServiceAt`
  - option: `leaveAt`, `arriveAt`, `legs`, `warnings`
  - 확실성은 leg마다, `later`와 `warnings`로 표시, 여정 전체 점수 없음
  - `warnings` code는 열린 enum
  - `tightTransfer`: 환승 120초 미만(`TIGHT_TRANSFER_SEC`)
    - 0~3분 TOPIS 예측 p90 오차 60~80초 (ADR 0014)
    - 데이터셋 도보는 분 단위, 역 안 도보 제외
    - 60초 catch margin이 120초 미만에서 그 오차를 덮지 못함
  - `connectionAtRisk`: 환승이 추정 불확실성 미만
    - 불확실성 150초(`ESTIMATE_UNCERTAINTY_SEC`)
    - 150초는 가장 긴 측정 horizon의 p90 오차
    - TOPIS 3~10분에서 1.5~2.5분 (ADR 0014)
    - HSSC engine 3정거장 앞 142초 (ADR 0018)
    - headway로 탄 ride는 headway 절반을 더함
    - headway 차량 도착은 저장된 `term` 안 어디든, 추정은 그 중간
    - headway board는 운행 미지정, 놓칠 운행 없음
  - 새 수단은 필수 필드가 다를 때만 kind 추가
  - wire에 예약해 둔 미서빙 kind 없음
- 근거: GTFS와 OTP의 leg 시각, 승객은 차량이 도착할 때 내림
- 감수: 더 긴 ride는 측정 없음, 150초는 하한

### D6. 생산자는 공유 interface 뒤의 door

- 결정: 생산자는 공유 `DepartureSource` interface를 구현하는 door
  - 공유 계층: departure query, departure board, `DepartureSource`
  - 버스 `departures`는 출처마다 하위 모듈(timetable, TOPIS)
    - 출처마다 생성자 의존성 4개 상한 안
  - 지하철은 `timetable/departures`
  - journey registry가 데이터셋 출처 id를 door에 매핑
  - `toCall` 하나가 도착판과 journey의 도메인 call을 매핑
  - 새 릴리스가 더한 저장 필드는 읽을 때 선택
    - api replica가 poller보다 먼저 배포 (ADR 0012 D3)
  - 계획된 route는 route·언어마다 single-flight 캐시, 최대 5초
  - 클라이언트는 15초마다 다시 요청(`private, max-age=15`)
  - planner는 MongoDB만 읽음

### D7. PoC는 두 캠퍼스 정문 사이 옵션 4개

- 결정: 인사캠 정문 ↔ 자과캠 정문, 방향마다 옵션 4개
  - 인자셔틀
  - 4호선 → 금정 → 1호선
  - 종로08 → 종로5가 → 1호선
  - 4호선 → 사당 → 7800
  - 정문과 혜화역, 성균관대역, 7800 정류장 사이는 walk
  - 도착순 정렬, "가장 빠름" 표시 없음, 강조는 클라이언트 몫
  - 인자셔틀: 정규와 학부대학 모든 운행, 누구나 탑승
  - 버스 leg는 상류가 예측한 차량까지만, TOPIS는 정류장마다 2대
    - 탈 수 있는 예측 차량이 없으면 차량 지정 없음
    - 그때 board는 정류장 도착 + headway 절반
    - headway는 poller가 저장한 TOPIS `term`
    - 그 leg는 `basis: estimate`
  - `seatsLeft: 0` 차량은 건너뜀
    - 좌석 null은 탑승 가능, 7800은 입석 없음
  - 출발 시각은 "지금"만, departure query는 `from`을 받음
  - 남은 운행이 없으면 `notRunning`, `nextServiceAt`에 다음 첫 출발
    - 셔틀과 지하철은 시간표, 버스는 저장된 TOPIS `firstTm`
    - 다음 출발이 같은 운행일 안이면 `reason: notStarted`
    - 다음 운행일이거나 모르면 `reason: ended`
    - 막차부터 03:00까지는 `ended`와 아침 첫차
  - 운행일은 KST 03:00부터 다음 날 03:00
    - 7800 막차 호매실 도착 약 02:00 (ADR 0019)
    - 모든 PoC 노선의 밤이 03:00 전 끝남
  - 야간 TOPIS 응답에 도착 행이 없으면 저장된 첫차·막차 사용
    - poller가 정류장별 마지막 첫차·막차를 `jongro_routes` 문서에 보관
    - 값이 바뀔 때만 씀, 상류 호출 추가 없음
  - walk·환승·ride 분은 `journey-routes` 데이터셋 값과 증거
    - 네이버 지도 대중교통 길찾기에서 사람이 읽은 대략 실측
    - 역 안 도보 포함, api는 호출하지 않음
    - ride는 운행일 유형별 시간대 분(`rideMinutesBands`) 가능
    - door가 alight 정류장의 운행을 찾지 못할 때 사용
  - 라벨은 ko, en, zh
  - taxi와 요금 제외
    - 수도권 통합환승에서 leg 요금 합은 틀림
  - 사당, 금정, 종로5가는 `/subway/stations`의 서비스 역, campus 없음

### D8. 지하철의 다음 운행일 첫차는 운행일마다 한 번 읽음

- 결정: 막차 뒤 `nextServiceAt`의 첫차는 ride와 운행일마다 한 번 읽고 메모리에 보관
- 근거: 노선마다 표를 하나만 보관, 요청마다 읽으면 평일·휴일이 바뀌는 날 오늘 표와 계속 교체됨
- 감수: 보관한 뒤 push한 시간표는 그 운행일이 끝날 때까지 첫차에 반영 안 됨
