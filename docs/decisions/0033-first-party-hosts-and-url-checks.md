# 0033. first-party host는 코드 상수, 신뢰 목록은 용도마다 따로, URL은 엄격히 검사

- 문제: 잘못된 host나 URL은 앱에서 bridge나 화면을 잃어도 오류와 로그가 없음
- 결정: host는 상수 하나에서 파생, bridge·CORS·게임 목록 분리, 제공 전에 URL 검사

| ID | 결정 |
| --- | --- |
| D1 | first-party host는 모두 코드 상수 |
| D2 | bridge와 CORS는 별도 목록 |
| D3 | bridge에는 직접 배포하고 지금 쓰는 host만 |
| D4 | 게임 origin은 별도 신뢰 목록 |
| D5 | web view URL은 실제 경로만 통과 |
| D6 | 작성한 이미지는 media host 하나만 |

## 결정

### D1. first-party host는 모두 코드 상수

- 결정: web view, 미니앱, 게임, media, web site의 host는 코드 상수로만 작성
  - 제공하는 URL과 신뢰 목록을 같은 상수에서 파생
  - origin과 그 소유자는 dataset에 두지 않음 (ADR 0013 D2)
  - 미니앱과 게임은 하나마다 자기 origin, `<id>.mini.skkuverse.com`과 `<id>.game.skkuverse.com`
  - 예외는 공유 링크에 이미 쓰인 `eskara.miniapp.skkuverse.com`
- 근거: bridge 목록에 없는 host로 연 페이지는 오류와 로그 없이 bridge만 잃음
- 기각: 모듈마다 host 문자열 작성
  - 신뢰 목록과 어긋나도 드러나지 않음

### D2. bridge와 CORS는 별도 목록

- 결정: `BRIDGE_ORIGINS`는 native 기능 호출, `ORIGIN_TRUST`는 응답 읽기를 판정
  - 두 목록의 host가 같아도 합치지 않음
  - CORS는 읽기 method만 허용, credentials 없음
- 근거: bridge는 기기 기능을 그 host의 모든 페이지에 허용, CORS는 공개 응답 읽기만 허용
- 기각: 목록 하나로 통합
  - 응답만 읽는 host가 기기 기능까지 얻음

### D3. bridge에는 직접 배포하고 지금 쓰는 host만

- 결정: `BRIDGE_ORIGINS`에는 직접 배포하고 클라이언트가 지금 여는 host만 포함
  - 추가 전에 그 host의 페이지가 보내는 메시지와 iframe 유무 확인
    - Android의 iframe은 최상위 페이지의 허용을 물려받음
  - host 하나가 아닌 목록, 이전하는 동안 옛 host와 새 host를 함께 허용
  - 끝난 행사의 미니앱은 목록에서 제외
  - 제외한 origin도 `miniapps` dataset에 항목이 있는 동안 소유자 유지
    - 소유자 없는 `skkuverse.com` 시작 URL은 registry 검사가 거부
- 근거: 설치된 빌드는 자기 안에 담긴 host를 계속 열고, OTA는 같은 runtime version에만 도달
- 감수: 제외한 미니앱은 옛 링크로 열려도 bridge 메시지가 무시됨

### D4. 게임 origin은 별도 신뢰 목록

- 결정: 게임 origin은 `/app/config`의 `games.origins`로만 제공
  - bridge, CORS, 미니앱 소유자, manifest poller 목록에 넣지 않음
  - `games` dataset은 노출 여부와 여는 URL만, 순위와 점수 규칙은 이 저장소 밖
- 근거: 앱은 게임 페이지에 그 게임의 method만 허용, 미니앱 화면으로 열지 않음
- 기각: 게임을 미니앱 origin으로 등록
  - 게임 페이지가 미니앱 method 전부를 얻음

### D5. web view URL은 실제 경로만 통과

- 결정: `toWebviewUrl`이 web view origin의 실제 경로만 통과시킴
  - 루트 상대 경로와 절대 URL에 같은 검사
  - 파싱 전 원문을 https 링크 규칙으로 먼저 검사
  - 루트 경로와 모든 fragment 거부
  - web view host에만 적용, 외부 host의 URL 형태는 제한 없음
  - 실패는 예외 대신 `null`, 처리는 호출자가 결정
    - dataset push는 거부, 지도 장소는 그 버튼만 제외
- 근거: 틀린 경로에도 SPA가 HTTP 200으로 응답, 앱 오류 화면과 서버 로그 없음
- 감수: web view 페이지로 가는 anchor 링크 사용 불가
- 기각: 문자열 접두 비교
  - userinfo나 비슷한 이름으로 다른 host를 가리키는 URL도 통과

### D6. 작성한 이미지는 media host 하나만

- 결정: 사람이 작성하는 이미지 URL은 `MEDIA_ORIGIN`의 객체만 허용
  - importer와 서버가 같은 `isMediaUrl` 사용, 사본 금지
  - 객체 key는 내용 해시, 교체한 사진은 새 URL
  - bridge와 CORS 목록에 넣지 않음
- 근거: 만료되는 서명 링크와 외부 이미지는 기기에서 로그 없이 깨짐
- 기각: 모든 https 이미지 URL 허용
  - 붙여 넣은 URL이 언제 깨질지 서버가 알 수 없음
