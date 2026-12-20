# 0001. 문서는 Diátaxis로 나누고 값 대신 코드를 가리킴

- 문제: `docs/`가 규칙 없이 한 폴더에 쌓여 코드와 어긋난 값을 담음
- 결정: 독자의 필요로 폴더를 나누고 경로·개수는 코드를 가리킴

| ID | 결정 |
| --- | --- |
| D1 | `docs/`는 독자의 필요로 Diátaxis 폴더에 나눔 |
| D2 | 문서는 값을 복사하지 않고 코드를 가리킴 |
| D3 | markdownlint가 `docs/`를 검사 |
| D4 | 나눈 옛 문서는 `superseded` 안내 stub으로 남김 |

## 결정

### D1. `docs/`는 독자의 필요로 Diátaxis 폴더에 나눔

- 결정: 주제가 아닌 독자의 필요로 폴더 선택
  - `how-to`, `reference`, `explanation`, `decisions`, `archive`
  - `internal` 폴더 없음, 운영 설정과 데이터는 저장소 밖
  - 코드 구조는 ADR 0010
- 근거: 2026-07, 큰 문서 2개에 reference·explanation·결정·runbook 혼재
- 기각: 폴더 하나와 우선순위를 정한 산문 규칙
  - 코드와 어긋난 바로 그 구성

### D2. 문서는 값을 복사하지 않고 코드를 가리킴

- 결정: 코드의 경로, 버전, 개수를 문서에 복사하지 않음
  - ADR 외 문서는 frontmatter, H1 하나, 한 줄 요약으로 시작
  - ADR 머리는 ADR 0032 D1
- 근거: 2026-05 NestJS 이전 뒤 README 외 전 문서가 옛 Express 구조 설명

### D3. markdownlint가 `docs/`를 검사

- 결정: markdownlint가 `docs/` 전체를 검사
  - `archive`만 제외, 지난 시점의 기록

### D4. 나눈 옛 문서는 `superseded` 안내 stub으로 남김

- 결정: 나눈 옛 문서는 삭제 대신 `superseded` 안내 stub으로 변경
  - 들어오는 링크와 git 이력 유지
