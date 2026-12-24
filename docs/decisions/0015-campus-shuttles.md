# 0015. 캠퍼스 셔틀은 학교 시간표와 경로 API 추정으로 제공

- 문제: 셔틀은 GPS 없음, 학교는 소요 시간 미공지 (관리팀, 2026-10-08)
- 결정: 시간표는 학교 자료, 도착 추정은 TMAP·NAVER와 버스전용차로 모델

| ID | 결정 |
| --- | --- |
| D1 | wire는 선택 필드와 새 경로로 확장, `screenType`·smart `status` 값 추가 금지 |
| D2 | 통학셔틀은 노선이 service, 방향이 route type, 행이 운행 1회 |
| D3 | 정류장과 시각은 학교 자료, 일부는 owner 선택 |
| D4 | 정류장 사진은 NAVER 거리뷰 캡처, 수동 확인 |
| D6 | 예측은 TMAP, live·확정 값은 NAVER |
| D7 | 전용차로 시간대의 인자셔틀 운행은 버스전용차로 모델 |
| D8 | probe가 광역버스 3개 노선으로 구간 시간 측정, 예측은 지난주 확정 값 |
| D9 | 하루는 학기 기록으로 결정 |
| D10 | 정류장 지도는 group 단위, 통학셔틀은 미제공 |

## 결정

### D1. wire는 선택 필드와 새 경로로 확장, `screenType`·smart `status` 값 추가 금지

- 결정: 설치된 앱이 모르는 값 대신 선택 필드나 새 경로 추가
  - 새 `screenType`·smart `status` 값 금지
  - schedule group은 선택 필드만, 필드 없으면 v1 동작
  - 시간표 시작·종료는 pattern의 유효 범위
  - 모양이 바뀌는 응답은 고정된 경로 옆 새 경로
    - 예: 배열 `data`의 `/ui/home/transitlist` 옆 `/ui/home/transit`
  - transit `link` 항목 대상은 webview, 미니앱, 외부 URL, 모든 빌드가 가진 경로
    - 빌드에 없는 경로는 expo-router의 unmatched-route 화면
  - native 화면은 자체 `kind`
  - 강남·양재 항목은 `notes` 유지 ("양재역 07:45", "양재역 먼저 하차")
    - `stopTimes`를 읽지 않는 빌드용
  - 모든 제공 항목에 `index`, 없는 override 항목은 1부터 순번
  - 날짜 `display`는 새 값 허용: `notPosted`, `upcoming`, `ended` (owner)
    - 모르는 `display`의 설치 빌드 호환 경로 없음
- 근거: OTA 없는 Flutter 3.4.0·RN 3.5.0 빌드가 모르는 `screenType`·`status`에서 빈 화면·오류 카드
- 기각: 시작 전 시간표를 smart `status`로 표시
  - `upcoming`은 옛 빌드가 깨짐, `suspended`는 첫 운행 전 운휴로 보임

### D2. 통학셔틀은 노선이 service, 방향이 route type, 행이 운행 1회

- 결정: 노선 하나가 service, 등교·하교가 route type, 시간표 한 행이 버스 운행 1회
- 기각: 방향별 service
  - 등교 탭에 5개 정류장이 섞이고 "다음"이 다른 정류장 버스를 가리킴
- 기각: 노선 × 방향 10개 service
  - 탭이 너무 많음
- 기각: 노선별 group 5개
  - 거의 같은 카드 5개, owner 기각
- 기각: 탑승 정류장별 route type
  - 시뮬레이터에서 버스 4대가 "1대" 표시 8행, 8대로 읽힘

### D3. 정류장과 시각은 학교 자료, 일부는 owner 선택

- 결정: 정류장과 시각은 학교 자료, 다음은 owner 선택
  - 인자셔틀 전 운행(학부대학 포함)은 관리팀 2026-10-08 답변의 승하차 장소
    - 학부대학 2026-08-28 공지의 다른 표현은 미채택
  - `hakbu`는 시간과 분실물 연락처용 route type
  - 인→자 두 번째 하차지 복지회관 앞은 제외
  - 인자셔틀 하차 시각은 `null`
  - 통학셔틀 시각은 학교 2026-10 시범 공지와 2026-10-07 등교 정정
  - 통학셔틀 `busCount`는 1, 학교 초안 배차 열의 운행당 1대
    - "8~10대 투입"은 전체 차량 수
  - 하교 양재 도착은 강남 도착 − 5분, 등교 운행의 두 정류장 간격
  - 등교 하차지는 첫 캠퍼스 하차 지점 `nsc-n-center`, 추정도 그 도착

### D4. 정류장 사진은 NAVER 거리뷰 캡처, 수동 확인

- 결정: 정류장 사진은 NAVER 거리뷰 캡처, 자체 사진으로 교체 가능
  - 학기마다 NAVER Map 사이트에서 정류장별 파노라마 확인
  - NAVER가 다시 찍은 정류장은 재캡처
- 기각: NAVER 내부 파노라마 API 자동화
  - NAVER 약관이 자동 수집 금지

### D6. 예측은 TMAP, live·확정 값은 NAVER

- 결정: 예측은 운행 출발 시각 기준 TMAP 타임머신 예보
  - live 값은 NAVER Directions 5 실시간, 출발 시각 지정 불가
  - 확정 값은 시간표 출발 시각의 NAVER 값, 버스가 그 교통에 진입하는 시점
  - 버스전용차로 운행의 예측은 D8
- 기각: Kakao Mobility 미래 경로
  - 파트너 계약 필요, 약관이 캐싱 금지
- 기각: Google Routes
  - 한국 자동차 경로 미제공
- 기각: NAVER 표본의 자체 중앙값
  - owner가 예보 값 하나를 선호
- 기각: 시간표 파일에 TMAP 값 저장
  - TMAP 약관의 24시간 보관 기한
- 기각: 출발 시점 NAVER 값만 사용
  - 승객이 보는 출발 전에 값 없음

### D7. 전용차로 시간대의 인자셔틀 운행은 버스전용차로 모델

- 결정: `LANE_HOURS` 안에 출발하는 인자셔틀 운행은 버스전용차로 모델
  - NAVER·TMAP 모두 경부고속도로를 일반 차로 속도로 계산
  - 운행의 모델은 tick이 아닌 출발 시각으로 결정
  - 한 운행은 예측부터 확정까지 같은 모델
  - 통학셔틀은 `car`, 경로의 0–6%만 전용차로 (NAVER, 2026-10-17)
  - 전용차로 이용 여부 변경은 `LANE_STRATEGIES`나 `bus-lane-corridor` 데이터 수정
- 근거: 2026-10-16 확정 값 83.9분·115분, 승객 실제 이동보다 10–30분 김
- 감수: 전세버스가 전용차로 시간대에 늘 전용차로를 탄다고 가정
- 감수: 첫 정류장은 구간 앞, 나머지는 모두 구간 뒤라고 가정
  - 구간 앞에서 두 번 태우는 노선에는 이 모델 사용 불가
- 감수: TOPIS 장애 시 live 작업 실패, 값은 `car` 모델로 계속 제공
- 기각: 경유지로 경부 경로 강제
  - NAVER +6–12분, TMAP +14분 악화

### D8. probe가 광역버스 3개 노선으로 구간 시간 측정, 예측은 지난주 확정 값

- 결정: 한남–신갈 구간을 TOPIS `getBusPosByRtidList` 8800·5000·5005로 측정
  - 전용차로 운행의 예측은 최근 주 같은 slot의 확정 값
  - 그 값은 전용차로와 slot의 시내 교통 반영, 호출 없음
  - 예측에서 live로 넘어갈 때 10–30분 점프 제거
- 기각: GBIS v2, TAGO
  - 403 응답
- 기각: `getArrInfoByRouteAllList`의 `traTime`
  - 관측 시간보다 5–6분 큼
- 기각: 5100, 5001B 노선
  - 양재·죽전에서 합류, 추가는 데이터 변경

### D9. 하루는 학기 기록으로 결정

- 결정: 주제가 발행한 학기 기록으로 날짜마다 `display` 하나 결정
  - 기록: skkuverse-crawler가 `MONGO_DB_NAME_BUS_CAMPUS`의 `content_terms`에 발행
    - 주제: `shuttle.campus`, `shuttle.commute-<line>`, `shuttle.hssc`
    - 문서 1개: 학교 게시물 1개, 학기 1개 (학년도, `semester1`·`summer`·`semester2`·`winter`)
    - 학기마다 최고 `version`이 유효, 삽입 뒤 불변
    - `facts`: 게시물 `title`, 명시된 `dates`(없으면 null), service별 요일 pattern
    - vendored schema와 맞춘 zod mirror로 읽음
  - 발행 전 주제의 service는 저장된 `bus_schedules` pattern 그대로
  - 발행 뒤 주제의 service는 학기 기록만, 저장 pattern은 fallback 아님
    - 저장 pattern은 학교가 이미 대체한 시간표
  - mirror가 거부한 version은 `bus.shuttle_revision.refused` 오류, 그 학기 직전 version 사용
    - 모든 replica가 같은 마지막 정상 version 제공
  - 정상 version 없는 학기는 그 날짜만 `503 BUS_SCHEDULE_UNAVAILABLE`
  - 학기를 말하지 못하는 version은 주제 전체 거부
  - 읽기 실패는 마지막 정상 읽기 유지, ADR 0013 D6
  - `SERVICE_CONFIG`가 service마다 `continuous`·`fixed-term` 선언
    - 캠퍼스 셔틀은 매 학기 운행하는 `continuous`, 평소 운행 요일 포함
    - 통학셔틀은 게시물 날짜 동안 운행하는 `fixed-term`
    - 학교 페이지에 운행 방식 없음
    - 끝난 `continuous` service는 타입상 표현 불가
  - 순서: date override, 공휴일·학교 휴일, 그 날짜 학기의 시간표 (ADR 0021)
    - 발행 전에 쓴 override도 삭제 전까지 학기 기록보다 우선
  - `fixed-term`은 날짜 범위 안 기록만, `continuous`는 날짜의 학기로 매칭
  - `display` 값
    - `schedule`: 학기 운행, 1부터 번호, 학기 pattern 밖 요일은 `hidden`
    - `hidden`: smart view에서 빠지고 week view에는 제공
    - `notPosted`: 기록 없는 학기의 `continuous` service, 평소 운행 요일만
    - `notPosted` 날: 운행 없음, 학기 이름과 학교 게시 페이지 `link`가 있는 안내 1개
    - `upcoming`: `fixed-term` 첫 날짜 전, 그 기록의 운행과 시작일 안내
    - `ended`: `fixed-term` 마지막 날짜 뒤 모든 날, 운행 없이 `schedule.ended` 안내
    - `ended`인 smart view는 `active` 유지, 그 날로 열림
    - `noService`: 휴일 `label`
  - 홈 버스 카드와 정류장 목록에서 끝난 service 제외
    - 카드: 화면의 모든 service가 끝났을 때
    - 정류장: 그곳에 서던 셔틀 노선이 모두 끝났을 때
    - `fixed-term` service만 끝남
  - `/ui/home/transit` 버스 항목 `mark`("시간표 공지 전"): 화면의 모든 service가 오늘 `notPosted`
  - 미발행·읽기 불가 주제의 service는 `mark`·종료 없음
- 기각: 게시 전 학기에 직전 학기 운행 제공
  - 학교가 게시하지 않은 운행 표시
- 기각: 날짜에 제공 학기 이름 필드
  - 안내 문구가 이미 학기 이름 포함

### D10. 정류장 지도는 group 단위, 통학셔틀은 미제공

- 결정: 정류장 지도 제공 여부는 group마다 결정, 캠퍼스 셔틀은 제공, 통학셔틀은 미제공 (owner)
  - dataset은 모든 정류장의 지도 안내를 유지, push 검사도 그대로
- 기각: 정류장마다 제공 여부 저장
  - 두 group이 같은 캠퍼스 정류장을 제공, 한쪽만 끌 수 없음
