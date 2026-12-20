# 0021. 날짜 질문은 calendar module 하나가 답함

- 문제: 학기·방학과 학교 휴일을 아는 곳이 없고 날짜 답이 여러 module에 흩어짐
- 결정: calendar module 하나가 모든 날짜 질문에 답함, 학기는 수집본 우선

| ID | 결정 |
| --- | --- |
| D1 | 날짜 질문은 `CalendarService` 하나가 답함 |
| D2 | crawler가 학사일정을 수집하고 서버는 읽기만 함 |
| D3 | 수집본 없는 학년도는 기본 규칙으로 답함 |
| D4 | 학교 휴일은 dataset이 수집본보다 우선 |

## 결정

### D1. 날짜 질문은 `CalendarService` 하나가 답함

- 결정: 모든 기능의 날짜 질문은 calendar module의 `CalendarService`로
  - `current()`: rest day와 수집 학년도를 1회 읽은 snapshot
  - `dayOf(date)`: KST 날짜의 공휴일, 학교 휴일, 학기 기간을 함께 답함
  - `revisionKey`: rest day revision과 수집 학년도별 `contentHash`
  - 공휴일 외 `dayOf` 답이 바뀌면 `revisionKey`도 바뀜
  - snapshot으로 만든 cache는 `revisionKey`로 key, 두 revision 혼합 없음
  - `publicHolidayName(date)`: 공휴일만 읽는 가벼운 호출
  - 학기 기간 이름: 학년도와 `semester1`·`summer`·`semester2`·`winter`
  - 방학은 앞 학기 이름, 1학기 시작 전은 전 학년도 `winter`
  - 셔틀 시간표가 기간 이름으로 학기 기록 선택 (ADR 0015 D9)
  - `skku-rest-days` dataset 소유
  - 공휴일은 crawler가 쓰는 `public_holidays`를 읽기만 함 (ADR 0017 D9)
- 기각: root 옆 `academic/`·`rest-days/` sub-module
  - 부모는 자식을 import하지 않음 (ADR 0010 D3)
  - 읽기 쪽이 root, 세 읽기에 repository 하나

### D2. crawler가 학사일정을 수집하고 서버는 읽기만 함

- 결정: 서버는 `academic_calendars`를 읽기만 하고 쓰지 않음
  - 형식은 crawler 소유 (`AcademicYearDoc`)
  - crawler가 SKKU 학사일정을 매일 수집, 학년도는 3월 1일부터 2월 말일
  - 읽기는 쓰는 field만 projection, 문서마다 zod 검사
  - 실패 문서는 제외, `academic_calendar.invalid_document` 기록
  - 실패 조건: 1·2학기 순서가 학년도 안에 없음, `_id`가 학년도와 다름, 없는 날짜
  - 제외된 학년도는 D3 규칙으로 답함, 이용자에게 오류 없음
  - cache는 공휴일과 같은 TTL, reload 실패 동안 stale 값 제공
  - 제공할 값 없는 읽기 실패: 수집 학년도 없음으로 처리, 전부 규칙으로 답함
  - 이때 `academic_calendar.read_failed` 기록
  - 재시도는 `ACADEMIC_READ_RETRY_MS` 뒤

### D3. 수집본 없는 학년도는 기본 규칙으로 답함

- 결정: 유효 수집본이 없는 학년도는 규칙으로 학기 계산
  - 1학기 시작: 03-02, 주말이면 그 뒤 공휴일 아닌 첫 평일
  - 2학기 시작: 09-01에 가장 가까운 월요일
  - 학기 끝: 시작 + 16주 전의 마지막 평일
  - 나머지 날은 방학
  - 규칙의 공휴일은 calendar 자신의 공휴일
  - `academic_calendar.rule_fallback`은 학년도마다 시간당 최대 1회
- 근거: SKKU가 공개한 2024~2026 학기 경계 6개 모두 재현
- 기각: "03-02 이후 공휴일 아닌 첫 평일"
  - 2026 개강일 03-02는 대체공휴일, 그 규칙은 03-03 답함

### D4. 학교 휴일은 dataset이 수집본보다 우선

- 결정: 날짜의 학교 휴일은 `skku-rest-days` label 우선, 정확한 날짜와 매년 날짜
  - dataset에 없으면 수집 행 제목, 괄호 속 수업일수 제거
  - 예: 2025 `공부자탄강일(수업일수 1/4)`
  - `dayOf`가 답한 출처 표시
  - 운영자는 crawler 변경 없이 `npm run data`로 수정·추가
  - 운행 없는 날 label: dataset 휴일, 공휴일 이름, 수집 휴일 순서
  - 이 순서는 `toNonOperatingDayLabel`
  - dataset label은 운영자의 의도된 선택, 공휴일보다 우선
- 근거: 2026-09-25 수집본은 건학기념일, 공휴일은 추석, 이용자가 아는 이름은 추석
