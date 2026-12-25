# 0035. `main`은 `dev`의 merge commit만 받고 CI는 secret 없이 실행

- 문제: 공개 저장소라 누구나 PR을 열고, 보안 PR은 출하 branch에 바로 열림
- 결정: 작업은 `dev`, 출하는 `main`, 예외는 Dependabot 보안 PR 하나

## 결정

### D1. `main`은 `dev` → `main` PR의 merge commit만 받음

- 결정: 모든 변경은 `dev`에 먼저, `main`은 `ci / gate`를 통과한 출하 PR만
- 기각: squash merge
  - `dev`와 `main`의 이력이 갈라짐

### D2. Dependabot 보안 PR만 `main`에 직접 merge

- 결정: npm 보안 PR은 `ci / gate` 통과 즉시 손으로 merge, 대기 기간 없음
  - auto-merge 없음
  - major 버전이면 닫고 upgrade를 따로 진행
  - merge 직후 `main`을 `dev`로 merge
- 근거: GitHub은 `target-branch`와 무관하게 보안 PR을 기본 branch에 생성
- 근거: `main`을 `dev`로 되돌리지 않으면 다음 출하 PR이 lock 파일에서 충돌
- 감수: npm 버전 update는 변경마다 package 하나씩 손으로

### D3. PR의 CI는 secret 없이 저장소 안의 것만으로 실행

- 결정: CI는 읽기 전용 token만 갖고 다른 저장소를 clone하지 않음
  - contract와 문서 검사 도구는 hash로 고정한 사본
- 근거: fork와 Dependabot PR에는 secret이 전달되지 않음
- 기각: 검사 도구를 실행 때마다 받아 오기
  - 접근에 secret이 필요해 외부 PR은 검사 불가
