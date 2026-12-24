# 0014. 종로 실시간은 측정한 TOPIS 동작 위에 구현

- 문제: TOPIS 가이드(data.go.kr 15000314)가 실제 응답과 다름, `traTime`은 초
- 결정: 측정한 응답을 기준으로 TOPIS 값을 보정 없이 사용
- 측정: 2026-10-17 종로02·07·08 35분, 20초 간격, 위치 1,117행과 도착 예측 약 4,600건

| ID | 결정 |
| --- | --- |
| D1 | 도착은 TOPIS 예측 그대로, 분은 정수 |
| D2 | 승객 수는 TOPIS 보고값 그대로 제공 |
| D3 | 기점 정차 판정은 TOPIS 관측 시각 무시 |
| D4 | registry는 매 tick 도착 목록으로 동기화 |
| D5 | `getStaionByRoute`의 첫차·막차 시각 미사용 |
| D7 | 버스 유형은 차량 단위, TOPIS 코드 그대로 |
| D8 | 정류장 방면은 TOPIS 값, 노선선과 함께 저장 |
| D9 | 종로 궤적의 정차·구간 시간은 측정값 기준 |
| D10 | 폴링 주기는 TOPIS 갱신 주기보다 조금 길게 |
| D11 | 노선 속성을 읽은 적 없으면 종로 group만 빼고 200 |

## 결정

### D1. 도착은 TOPIS 예측 그대로, 분은 정수

- 결정: TOPIS 도착 예측의 보정과 tick 사이 보간 없음
  - 옛 realtime 경로 `minutes`는 정수 분, 초 카운트다운 없음
  - live 경로 시각은 ADR 0019 D1
- 근거: 2026-10-17 위치 API 대비 p90 오차, 0–3분 예측 60–80초, 3–10분 예측 1.5–2.5분

### D2. 승객 수는 TOPIS 보고값 그대로 제공

- 결정: `passengerCount`는 `rerdie_Div` 2 행의 `reride_Num` 그대로
  - `crowding`은 노선별 좌석 수 대비 3단계 배지
  - 위치 API `congetion` 미사용, 측정값 항상 0
- 근거: 2026-10-17 `reride_Num`은 승차 태그 − 하차 태그, 0–33
- 감수: 하차 태그 생략 승객만큼 과다, 종점에서 0 근처

### D3. 기점 정차 판정은 TOPIS 관측 시각 무시

- 결정: ord 1에서 `lastStTm` 0인 버스의 반복 관측은 정지로 판정
  - 기점 대기 버스는 TOPIS가 `dataTm` 갱신 중단
  - 그 버스는 `stopFlag` 0, 도착 행에서 자주 빠짐
  - `waiting`은 도착 문구로 끝나지 않음
    - 정지한 기점 관측 21건 전부 1번 정류장에 곧 도착이나 시각 표시
- 근거: 2026-10-17 `sectOrd` 1의 148행 전부 `lastStTm` 0, 그 밖 969행 0건
- 기각: `dataTm`으로 기점 정차 판정
  - 기점 대기 버스가 `running`으로 보임

### D4. registry는 매 tick 도착 목록으로 동기화

- 결정: `jongro_routes` 정류장 목록을 매 tick `getArrInfoByRouteAll` 행과 비교
  - 도착 행이 모든 정류장과 ord 포함, 추가 호출 없음
  - route-path poller는 `getStaionByRoute`를 부르지만 `jongro_routes`에 쓰지 않음
  - 컬렉션마다 쓰는 주체 하나
  - 같은 목록이 `OBSERVATIONS_TO_APPLY`회 연속이면 자동 적용
  - `MAX_CHANGED_SHARE_TO_APPLY` 넘는 변경은 보류, 사람이 TOPIS와 대조 뒤 기록
- 감수: 큰 노선 개편은 사람이 기록할 때까지 옛 정류장 제공
- 기각: `busRouteInfo/getStaionByRoute`로 매일 동기화
  - poller가 매 tick 읽는 목록에 호출과 일정 하나 추가

### D5. `getStaionByRoute`의 첫차·막차 시각 미사용

- 결정: 정류장별 `beginTm`·`lastTm` 저장과 제공 없음
- 근거: 2026-10-18 종로07 값이 `18:17`이나 `:`

### D7. 버스 유형은 차량 단위, TOPIS 코드 그대로

- 결정: poller는 TOPIS 가이드의 코드 3개만 저장, 그 밖 코드는 생략
  - `0` 일반, `1` 저상, `2` 굴절
  - 위치의 `busType`, 도착 slot의 `busType1`·`busType2`
  - live 경로는 차량 단위로 읽음, ADR 0019 D13
- 근거: 2026-10-23 두 API의 유형이 모든 버스에서 일치, 버스 없는 slot은 `0`

### D8. 정류장 방면은 TOPIS 값, 노선선과 함께 저장

- 결정: `getStaionByRoute`의 정류장별 `direction`을 `jongro_route_paths`에 저장
  - 매일 노선선 동기화가 이미 호출, 추가 호출 없음
  - 값 없음이나 빈 값은 `null`, 문자열 아닌 값은 응답 거부
  - 노선선 version 해시에 `direction` 포함
  - `/bus/config`가 realtime 노선의 방면으로 제공, ADR 0019 D16
- 근거: 2026-10-23 종로 3개 노선 모두 회차 다음 정류장(`transYn: Y`)에서 방면 전환

### D9. 종로 궤적의 정차·구간 시간은 측정값 기준

- 결정: 정차 버스의 출발 예상은 정류장 첫 관측 뒤 `DWELL_SECONDS`
  - 다음 정류장 시각 사이 최소 `MIN_SEGMENT_SECONDS`
- 근거: 2026-10-18 종로02·08 정차 23회 중앙값 13초, 같은 차 ETA 간격 최소 27초

### D10. 폴링 주기는 TOPIS 갱신 주기보다 조금 길게

- 결정: 노선별 `pollIntervalMs`는 TOPIS의 `dataTm` 갱신 주기보다 조금 길게
  - `/bus/config`의 `refreshInterval`도 같은 초, 앱은 cache가 바뀌는 주기로만 요청
  - 버스전용차로 probe는 위치 operation만 호출, 도착 operation은 poller 전용
- 근거: TOPIS 일일 한도는 key와 operation 단위, 같은 key를 쓰는 모든 호출을 합산

### D11. 노선 속성을 읽은 적 없으면 종로 group만 빼고 200

- 결정: `jongro-route-attributes`를 읽은 적 없으면 `/bus/config`와 홈 교통 화면은 종로 group 없이 200
  - ADR 0013 D6의 503 대신 정의한 응답
  - 종로 group 하나와 옛 realtime 경로는 503
  - 셔틀 group은 이 dataset을 읽지 않음
- 감수: 그동안 앱에 종로 노선 없음
- 기각: `bus-stops`를 읽은 적 없을 때도 셔틀 group만 빼고 200
  - 앱이 저장한 정상 config를 셔틀 없는 config로 덮어씀
