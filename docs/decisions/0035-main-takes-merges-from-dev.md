# 0035. 모든 변경은 dev를 거쳐 main에 들어간다

- 문제: 공개 저장소라 누구나 PR을 열 수 있고, GitHub이 만드는 보안 PR은 출하 branch인 `main`에 바로 열린다.
- 결정: 작업은 `dev`에 모으고 `main`은 `dev`의 PR만 받는다. 예외는 Dependabot 보안 PR 하나다.

```text
작업 → dev → dev에서 main으로 PR → CI 통과 → merge commit
Dependabot 보안 PR → main → CI 통과 → 손으로 merge → main을 dev로 merge
```

## 결정

### D1. main에는 무엇이 들어가나

- 결정: `dev`에서 연 PR이 CI(`ci / gate`)를 통과하면 merge commit으로 넣는다.
- 이유: merge commit을 쓰면 `dev`의 커밋이 그대로 `main`에 들어가 두 branch의 이력이 하나로 이어진다.
- 예: 버그 수정 커밋도 `main`에 바로 넣지 않고, `dev`에 넣은 뒤 다음 출하 PR로 함께 보낸다.
- 제외: 커밋을 하나로 합쳐 넣는 squash merge. `dev`와 `main`의 이력이 갈라진다.

### D2. Dependabot이 연 보안 PR은 어떻게 하나

| 경우 | 할 일 |
| --- | --- |
| major 버전이 아니다 | CI를 통과하면 바로 사람이 `main`에 merge한다. 자동 merge는 켜지 않는다 |
| major 버전이라 쓰던 방법이 바뀔 수 있다 | PR을 닫고, 버전을 올리는 일을 따로 계획한다 |

- 이유: GitHub은 `target-branch` 설정과 관계없이 보안 PR을 `main`에 열어서, `dev`를 거치게 할 수 없다.
- 한계: Dependabot은 npm의 보안 PR만 연다. 보안과 관계없는 npm 버전은 사람이 package를 하나씩 올려야 한다.

### D3. 보안 PR을 넣은 뒤 dev는 어떻게 맞추나

- 결정: `main`에 넣은 사람이 바로 이어서 `main`을 `dev`로 merge한다.
- 이유: 그러지 않으면 `dev`에는 옛 버전이 남아서 다음 출하 PR이 npm lock 파일에서 충돌한다.
- 예: `main`에서 package 하나의 버전이 올라가면, 바로 `dev`의 lock 파일에도 그 버전이 들어간다.

### D4. PR의 CI는 무엇을 가지고 실행하나

- 결정: 읽기만 되는 token과 저장소 안의 파일만 쓴다. secret을 쓰거나 다른 저장소를 clone하지 않는다.
- 이유: GitHub은 fork와 Dependabot이 연 PR에 secret을 주지 않는다. secret이 필요한 CI는 외부 PR에서 실패한다.
- 예: 다른 저장소와 맞추는 contract 검사 도구는 사본을 저장소에 두고, 사본이 바뀌지 않았는지 hash로 확인한다.
- 제외: 검사 도구를 실행할 때마다 받아 오기. 받는 데 secret이 필요해서 외부 PR을 검사할 수 없다.
