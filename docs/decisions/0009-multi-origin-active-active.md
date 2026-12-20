# 0009. poller는 리더 선출 전까지 하나만 실행

- 문제: api replica를 늘릴 때 poller 수를 정하는 규칙 없음
- 결정: poller 1개가 모든 api replica에 제공, 둘째 poller는 리더 선출 뒤

## 결정

### D1. poller는 리더 선출 전까지 하나만 실행

- 결정: 어느 호스트에서든 poller는 1개
  - 모든 api replica가 공유 `bus_cache`를 읽음
  - 둘째 poller는 리더 선출이 먼저
  - 예: DB 시계로 만료되는 MongoDB lease 문서
- 근거: ADR 0012가 poller 정확히 1개를 전제
