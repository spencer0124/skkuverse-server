# 0004. 빠진 config 값은 fallback 없이 boot와 배포를 멈춤

- 문제: 빠진 config 값의 조용한 fallback이 데이터를 엉뚱한 DB에 쌓음
- 결정: 데이터를 옮기는 값은 기본값 없음, 배포 전 role별로 config만 로드

## 결정

### D1. 데이터나 경계를 옮기는 값은 기본값 없이 boot 실패

- 결정: DB 이름, 날짜 필터처럼 데이터나 경계를 옮기는 값은 기본값 없음
  - 빠진 값은 boot에서 exit, 설정할 변수 이름 출력
  - 필수 목록은 `requiredValues`, role별 scope는 ADR 0012 D4
  - 포트, poll 간격 같은 운영 기본값은 허용
  - 운영 기본값은 데이터 경로를 바꾸지 않음
  - `env-manifest` 테스트가 코드와 key 목록의 불일치를 실패 처리
- 감수: 필수 변수 추가마다 필수 목록, key 목록 2개, Jest dummy 값 수정
- 기각: 빠진 값의 안전한 fallback
  - laptop, CI, production 차이를 숨김
  - 몇 주 뒤 잘못된 DB에 데이터가 쌓인 채 발견

### D2. 배포는 컨테이너 교체 전 role마다 config만 로드

- 결정: 새 image 빌드 뒤, 교체 전에 같은 image로 config만 로드
  - 같은 `.env`, `NODE_ENV=production`
  - 포트, Mongo 연결, poller 없음
  - role마다 1회, role마다 필수 값이 다름
  - 실패 시 아무것도 교체하지 않고 중단
- 근거: 빠진 값이 배포 뒤 crash loop 대신 교체 전 몇 초 안에 실패
