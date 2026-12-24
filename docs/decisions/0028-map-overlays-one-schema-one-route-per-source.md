# 0028. 지도 오버레이는 스키마 하나, 데이터 출처마다 라우트 하나

- 문제: 축제가 기본 지도와 별개의 manifest·snapshot·캐시·마커 컴포넌트 보유
- 결정: 모든 레이어가 오버레이 스키마 하나를 그림, 출처마다 라우트 하나

| ID | 결정 |
| --- | --- |
| D1 | 모든 producer가 오버레이 스키마 하나 사용 |
| D2 | 데이터 출처마다 라우트 하나, 핀과 도형 함께 |
| D3 | `kind`는 renderer 이름, 열린 enum |
| D4 | 도형은 RFC 7946, 저장된 그대로 제공 |
| D5 | 텍스트는 가진 언어 전부, 액션은 완성된 값으로 전송 |
| D6 | 시트 본문은 별도 라우트 |
| D7 | 라우트 캐시는 출처의 변경 주기를 따름 |
| D8 | 노선 선은 초록 하나, 그리는 순서대로 나열 |
| D9 | 스타일 값은 클라이언트 기본값 쪽으로 실패 |

## 결정

### D1. 모든 producer가 오버레이 스키마 하나 사용

- 결정: campus, transit, event producer 모두 `mapOverlay` 타입으로 생성
  - 필드를 한 producer에만 추가하고 나머지에 빠뜨릴 수 없음
  - 한 종류에만 의미 있는 필드는 그 종류의 union 분기에만
  - `pinPriority`, `locationAccuracy`는 marker 전용
    - 겹친 zone은 디자인 선택, zone은 원래 영역
  - 할 말 없는 필드는 빈 값 (`subtitle: null`, `fields: []`), 생략 없음
    - 생략은 클라이언트 분기 하나 추가
  - `placeId`는 모든 tap 종류에서 문자열, 건물 숫자 id 포함
  - 건물 번호는 번호 레이어 오버레이의 `text`, 별도 `displayNo` 없음
  - event 오버레이 `placeId`는 장소 자체 id, 한 구획의 부스 둘은 탭 둘
  - 딥링크는 `<kind>:<placeId>`, `tap`의 두 필드
- 근거: umbrella ADR 0004 D1, 건물과 부스는 같은 종류, 같은 주소 체계

### D2. 데이터 출처마다 라우트 하나, 핀과 도형 함께

- 결정: 한 출처의 핀·폴리곤·선을 `kind`로 구분한 컬렉션 하나로 전송
  - zone은 도형이 영역인 장소
  - 한 출처 위 레이어들은 그 출처 endpoint 하나를 가리킴
  - 레이어는 자기 `layerId`의 오버레이만 사용
  - 토글 둘이 fetch 하나, 둘째 레이어의 네트워크 비용 없음
  - 캠퍼스 도형은 `campus_shapes` 컬렉션, `buildings` 문서의 필드 아님
    - `buildings`는 학교 데이터의 사본
- 근거: RFC 7946에 컬렉션 동질성 요구 없음, Mapbox·Leaflet·NAVER `Data` 모두 혼합 수용
- 감수: 끈 레이어의 오버레이까지 출처 전체 다운로드
- 기각: 도형마다 라우트 하나
  - 축제 하나에 fetch 둘, 서로 어긋날 수 있는 activation 읽기 둘
  - 탭 가능한 zone이 상세 시트 쿼리 밖에 위치
- 기각: `?layers=`·`?category=` 필터
  - 토글 조합마다 edge cache 분할
  - 한 출처의 두 레이어가 같은 문서를 두 번 다운로드

### D3. `kind`는 renderer 이름, 열린 enum

- 결정: `kind`는 도형이 아닌 클라이언트 renderer를 지칭
  - 도형 태그로는 선 컴포넌트 4개 구분 불가 (path, polyline, arrowhead path, multi-path)
  - 예약 kind: `polyline`, `arrowheadPath`, `circle`, `multiPath`, `groundImage`
  - kind 추가는 호환, 삭제·용도 변경은 호환 깨짐
  - 열린 enum임을 명시 (Google AIP-180)
  - 클라이언트는 모르는 kind를 건너뛰고 경고 로그, 화면 실패 없음
  - 그 오버레이만 건너뜀, 레이어와 형제 유지
  - 클라이언트는 `default:`에서 null 반환, `never` 단정 exhaustive switch 금지
    - 그 단정은 서버의 kind 추가를 옛 빌드의 crash로 전환
- 근거: Mapbox·KML·MapKit도 GeoJSON에 없는 도형을 feature 모델 밖에 둠
- 기각: 도형 태그 + `renderAs` 필드
  - 같은 union을 검증 없는 곳에 숨김

### D4. 도형은 RFC 7946, 저장된 그대로 제공

- 결정: 편집 파일의 `geometry`, MongoDB, wire 모두 같은 WGS 84 `[경도, 위도]` 객체
  - 서버에 좌표 변환기 없음
    - 축 뒤바뀐 서울 좌표는 오류 없이 서해에 찍힘, 변환 제거가 검사보다 강한 보장
  - 폴리곤 고리는 읽을 때 닫고 RFC 7946 §3.1.6 방향으로 정렬 (`toWirePolygon`)
    - MongoDB 직접 수정도 읽기에서 보정
    - 스크립트는 `tsconfig` 밖 CommonJS, import 시 보정은 shoelace 복사본 하나 추가
  - 재정렬은 위치 순서만 변경, 축 뒤바뀜 유발 불가
  - 기성 GeoJSON validator를 양쪽 끝에서 사용 가능
- 근거: `2dsphere`는 닫히지 않은 고리·자기 교차·외곽 밖 구멍을 거부, 뒤집힌 고리는 그대로 저장
- 감수: 클라이언트가 SDK에 맞춰 고리 방향 재정렬
- 기각: SDK 방향(외곽 시계 방향)으로 전송
  - `"type": "Polygon"` 이름 아래 잘못된 GeoJSON
  - 반전은 `[lng, lat]` 변환 옆 클라이언트 어댑터 하나에 위치
- 기각: payload를 `FeatureCollection`으로 명명
  - 예약 kind 3개는 도형 없음, 유효한 RFC 7946 불가
  - 키는 `overlays`

### D5. 텍스트는 가진 언어 전부, 액션은 완성된 값으로 전송

- 결정: `text`에 출처가 가진 언어 전부 포함
  - 건물은 `ko`·`en`, 작성된 부스는 `zh` 추가 가능
  - 서버에서 한 언어를 고르면 나머지 손실, public cache가 언어별로 분할
  - 빈 문자열 `en`은 `ko`로 대체
    - buildings 컬렉션의 두 writer가 빠진 영어 이름을 `""`로 저장
  - `webview` 값은 루트 상대로 작성, 전송 전 `WEBVIEW_ORIGIN` 기준 절대 URL
    - 상대 문자열을 URL opener에 넘기면 open redirect 형태
  - `route` 값은 루트 상대 유지, 앱 navigator로 전달
  - `miniapp` target은 작성 그대로 전송
  - 타입에 맞지 않는 값의 버튼은 버리고 장소는 제공
  - 미니앱 registry를 읽은 적 없으면 `miniapp` 버튼을 모두 버리고 장소는 제공, 503 없음
- 근거: 잃은 버튼은 복구 가능, 빠진 부스는 복구 불가

### D6. 시트 본문은 별도 라우트

- 결정: `GET /map/overlays/event/details`가 탭한 장소의 시트 제공
  - 오버레이는 지도·목록·핀 순위가, 시트 본문은 시트만 읽음
  - `/map/overlays` 아래, 핀과 같은 activation 판정과 1분 캐시
  - 메뉴 정정이 핀 정정과 함께 반영
  - 블록 `type`은 열린 enum, 클라이언트가 모르는 블록만 버림
  - 시트 `kind`는 닫힌 enum, 앱 빌드가 읽은 뒤에만 새 kind 전송 (ADR 0026 D3)
  - 깨진 블록·액션은 그것만 버리고 로그
  - 축제 시트 전체를 막는 500 없음
- 기각: 시트 본문을 오버레이에 포함
  - 핀만 그리는 클라이언트에 메뉴·사진 전송
  - 모든 renderer가 쓰는 타입 확대

### D7. 라우트 캐시는 출처의 변경 주기를 따름

- 결정: 라우트마다 `Cache-Control`을 출처 변경 주기에 맞춤
  - `/map/config`: `Cache-Control` 없음, 본문 ETag
  - `/map/config` activation 읽기 실패: 기본 레이어 제공, 건물 레이어 포함
  - `/map/overlays/campus`: 하루
    - 학교의 건물 이름·번호 변경은 세션 중 발생 안 함
  - campus 대체 지도(빈 buildings 읽기): `no-store`
    - buildings 읽기는 `[]`도 5분 캐시, 고정 URL에 대체 지도가 하루 고정될 위험
  - `/map/overlays/event`: 1분
    - 고정 URL, immutable 불가
    - 축제 당일 몰림 흡수, 운영 정정은 현장 도착 전 반영
    - 여닫는 시각은 payload에 포함, 짧은 TTL 불필요
    - 서버도 만든 본문을 `EVENT_CACHE_TTL_MS` 동안 재사용, dataset 신선도 한도에 그만큼 추가
    - 라우트 이름은 축제가 아닌 메커니즘, 다음 축제에 라우트·클라이언트 변경 없음
  - `/map/overlays/transit`: 1시간, 노선이 하나라도 빠지면 1분
  - transit을 읽은 적 없으면 빈 본문 대신 `503`
    - 공유 캐시가 빈 본문을 보관

### D8. 노선 선은 초록 하나, 그리는 순서대로 나열

- 결정: 종로 노선 선은 모두 지도의 마을버스 초록, 저장된 카드 색 미사용
  - 진한 초록 테두리, 공원·캠퍼스 위에서도 선 식별
    - 흰 테두리나 테두리 없음은 묻힘
  - 겹친 노선은 톤, 테두리, 방향 화살표로 구분
  - `BASE_LAYERS`가 쌓는 순서대로 레이어 나열, 앱이 그 순서로 추가
  - `jongro07_route`를 `jongro08_route` 뒤에 나열, 07이 위
    - 종로07과 08이 07 선의 약 60% 공유
  - TOPIS가 노선과 함께 주는 정류장은 저장만, 그리지 않음
    - place-dot 마커가 레이어 `zIndex` 무시, 정류장 캡션이 건물 이름을 가림
- 근거: NAVER는 `zIndex`가 같은 두 오버레이 중 나중 것을 위에 그림
- 기각: 노선마다 다른 색
  - owner가 시험 후 기각

### D9. 스타일 값은 클라이언트 기본값 쪽으로 실패

- 결정: 레이어 `style`의 모든 멤버는 선택, 클라이언트는 모르는 키 무시
  - 옛 빌드가 못 읽는 값은 그 빌드의 기본값으로 그림
  - 값을 안 보낸 레이어는 필드가 없던 때와 같게 그림
  - 축제 도형은 `fillOpacity`와 `outlineWidth`를 항상 전송
    - 앱의 도형 기본값은 불투명한 검정, 그 아래 부스를 가림
  - `shape` 미전송, 점과 핀의 전환은 앱이 정하는 기본값
  - 건물과 캠퍼스 도형 레이어는 색 미전송, 색은 앱 테마의 token
  - 이 저장소는 실패 방향만 기록, 앱 빌드별로 읽는 값 목록 미기록
    - 그 목록은 앱 소유, 이 저장소를 열지 않아도 낡음
- 근거: 여러 앱 빌드가 섞여도 안전
