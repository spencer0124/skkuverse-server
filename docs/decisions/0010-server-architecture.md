# 0010. 모든 기능은 building과 같은 구조로 만든다

- 문제: 기능마다 같은 일을 다르게 처리해서, 옆 파일을 따라 쓰는 에이전트의 새 코드가 점점 더 달라졌다.
- 결정: 모든 module이 `building` module의 구조를 따르고, 어긴 코드는 lint나 테스트에서 실패한다.

```text
요청 → controller → service ─┬─ repository → MongoDB
                             ├─ client → 외부 API
                             └─ .rules로 판단, .mapper로 모양 바꾸기 → 응답
```

## 결정

### D1. 코드를 어느 파일에 두나

| 파일 | 하는 일 |
| --- | --- |
| controller | HTTP 요청을 받아 service를 한 번 부른다 |
| service | 읽기와 계산을 모아 요청 하나를 끝까지 처리한다 |
| repository | MongoDB를 읽고 쓴다 |
| client | 외부 API를 부르고, 받은 데이터를 우리 모양으로 바꾼다 |
| `.rules` | 판단하고 계산한다 |
| `.mapper` | 판단 없이 모양만 바꾼다 |
| `.query` | MongoDB 문법을 만들기만 하고 실행하지 않는다 |

- 이유: 할 일로 파일이 정해지면 에이전트가 어느 module을 따라 써도 같은 구조가 나온다.
- 예: 건물 상세 요청은 service가 repository로 건물과 방을 읽고, mapper가 방을 층별로 묶는다.

### D2. 한 폴더에 같은 역할의 파일이 둘 필요하면 어떻게 하나

- 결정: 크기와 관계없이 하위 폴더를 만들어 sub-module로 나눈다. 바깥 폴더에는 module 파일과 함께 쓰는 코드만 남긴다.
- 이유: 나누지 않으면 한 파일에 섞여도 모른다. 2026년 10월에 `building` 커밋 20개 중 17개가 동기화나 조회 하나만 고쳤다.
- 예: 건물 검색과 건물 목록은 repository가 따로 필요해서 `search`와 `catalog` 폴더로 나뉜다.
- 제외: 요청과 데이터가 따로인 기능만 나누기. 사람이 판단해야 해서 테스트할 수 없다.

### D3. 다른 구조는 왜 고르지 않았나

| 다른 구조 | 이유 |
| --- | --- |
| 저장소 전체를 계층별 폴더로 나누기 | 커밋 177개로 따져 보니 커밋마다 건드리는 폴더가 2.43개에서 3.26개로 는다 |
| service 없이 함수만 쓰기 | 에이전트가 익숙한 Nest 방식과 다르고, poller에는 Nest의 주입이 필요하다 |
| entity와 aggregate까지 두는 DDD | 에이전트가 형식을 지나치게 만들고, 고칠 파일이 많을수록 더 실패한다 |
| 한 폴더에 두고 파일 이름 앞에 기능 이름 붙이기 | 기능이 섞여도 검사할 수 없다 |
| module 안에 역할별 폴더 두기 | `building`에서 재니 커밋마다 건드린 폴더가 1.68개에서 3.89개로 늘었다 |
| 바깥 module이 sub-module을 등록하기 | 서로 import하게 된다. 그래서 `AppModule`이 모든 sub-module을 등록한다 |
| 함께 쓰는 파일을 `core` 폴더에 모으기 | import 경로 79~94개가 바뀌고 폴더 규칙에 예외가 필요하다 |

- 결정: 위의 방법은 쓰지 않는다. 폴더에 파일이 많으면 VS Code 설정이 역할 파일 아래로 접어서 보여 준다.

### D4. 다른 기능의 코드는 어떻게 쓰나

- 결정: 그 기능의 `.service`나 `.module` 파일만 import한다. 타입만 가져오는 `import type`은 어느 파일에서나 된다.
- 이유: 다른 기능은 Nest가 주입하는 service로만 만난다. 타입은 실행할 때 사라져서 이 경계를 넘지 않는다.
- 예: 길찾기는 건물 DB를 직접 읽지 않고 `BuildingService`에 건물을 달라고 한다.

### D5. 받은 요청을 전달만 하는 service는 언제 만드나

- 결정: 다른 기능에 데이터를 내줄 때만 만든다. 같은 기능의 service는 이것을 거치지 않고 repository를 바로 쓴다.
- 이유: 다른 기능은 service만 import할 수 있어서, 할 일이 전달뿐이어도 service가 있어야 한다.
- 예: `BuildingService`는 다른 기능에 건물을 내주려고 있다. 건물 목록의 service는 `BuildingRepository`를 바로 쓴다.
- 제외: 모든 module에 전달용 service 두기. 하는 일이 없는 파일이라 에이전트가 건너뛴다.
- 한계: `BusCacheService`와 `UiScrollService`는 예외다. 같은 기능 안에서만 쓰는데도 전달만 한다.

### D6. 필요한 class나 함수는 어떻게 건네받나

| 필요한 것 | 받는 방법 | 예 |
| --- | --- | --- |
| 구현이 하나인 class | interface 없이 class를 그대로 주입받는다 | `BuildingRepository` |
| 구현이 둘인 역할 | `abstract class`를 두고 주입받는다 | 운영용과 로컬용이 따로 있는 `RateLimitPolicy` |
| 계산 도중에 하는 외부 호출과 DB 읽기 | 부르는 쪽이 넘긴 함수를 쓴다 | 셔틀 도착 예상이 받는 함수 묶음 `LiveEtaDeps` |

- 제외: 모든 class에 interface 짝 두기. 구현이 하나뿐이고, 테스트는 `overrideProvider`로 class를 바로 바꿀 수 있다.

### D7. 두 module이 서로 필요하면 어떻게 하나

- 결정: 둘을 합치는 코드를 한쪽으로 옮겨서 한 방향으로만 쓰게 한다.
- 이유: 알 수 없다.
- 예: 도착 예상 시각을 붙인 셔틀 시간표는 `eta` 쪽에 있다. 그래서 `eta`만 `schedule`을 쓰고 반대는 없다.
- 제외: Nest의 `forwardRef`로 서로 부르게 두기. 고르지 않은 이유는 알 수 없다.
