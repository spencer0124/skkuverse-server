---
title: Subway Arrivals and Public Holidays — Sources, Budget and Accuracy Policy
type: adr
status: accepted
owner: spencer0124
last-updated: 2026-12-20
audience: internal
---

# 0017. Subway Arrivals and Public Holidays — Sources, Budget and Accuracy Policy

> The decisions behind `src/subway/` and `src/calendar/` that the code cannot show: what the upstreams measured, which sources we may lean on, the call budget, how accuracy may be improved, and where holidays come from. Read it before you change a subway source, a polling window, an estimate rule or how a holiday is decided. Accepted 2026-10-22, for what shipped from 2026-10-17; how it works is [subway architecture](../explanation/subway-architecture.md) and [holidays architecture](../explanation/calendar-architecture.md), and the per-line measurements no test pins are under Upstream observations below.

## Context

- The Seoul real-time subway API cannot be shown as it comes. Measured on 2026-10-16 near 성균관대, a Korail section: `barvlDt` is always 0 there; 4 departed trains were still listed as "도착" 89–145 s later, because a Korail section never reports a departure; one response held 7 duplicate rows, 2 ghost trains and timestamps in the future. The merge rules (newest row per train, no future rows, departures from the train map, only scheduled trains served) answer these.
- The Seoul Metro train map (`smss.seoulmetro.co.kr`) shows departures, Korail sections included, but has no timestamps and was sometimes behind the API (train 0496, 2026-10-16).
- Every estimate is measured: `subway_predictions` against observed arrivals, reported by `GET /internal/subway/accuracy`.

## Decision

### D1. Subway is its own top-level feature

`src/subway/` is a top-level module, not a sub-module of `src/bus/` and not part of a new transit module (owner, 2026-10-15, umbrella issue 65). `src/calendar/` is top-level because bus and subway both read it.

### D2. The train map is a guest source

The train map is an unofficial page with no robots.txt (404 on 2026-10-16). We crawl it at most once every 15 s, one request for every line, with a `User-Agent` naming skkuverse, and nothing may depend on it: when it fails or changes, the API and the timetable keep serving at lower accuracy.

### D3. The call budget is ours, not the upstream's

The daily ceilings (`config.subway`) are runaway guards of our own, not the upstream's limits, kept as code constants rather than configured values, since a configured value needs a deploy to change too.

### D4. Every platform is polled all service day

Each served platform is observed for its whole service window. Rejected by the owner (2026-10-18): a per-station or commute-hours window, though it is the obvious way to cut the weekday API calls.

### D5. Rules, not calibration

Estimates are rules over observed events and the timetable (owner, 2026-10-18). No fitted offset, clamp or statistical correction ships until the accuracy report shows it is needed; a line's published countdown is served `live` even where it is known to run early (line `2`). Rejected: a fixed time per remaining station, which ignores each train's own timetable row.

### D6. Fix a lost train by coverage, not by a new rule

When the tracker loses a train between stations, track every station between and ahead of the served platform instead of changing an estimate rule: positions stay one call per line and events stay at served platforms, so coverage adds no upstream call and no database write. Rejected (2026-10-18, a 수인분당 train shown 10–16 min late): bounding standing time by `lastSeenAt`, a per-line "reports no departures" cap, and per-direction station sets in the route model.

### D7. 신분당 trainsets are matched to runs

Rejected: serving 신분당 from the timetable alone, which discards the freshest positions of any line (median lag 6–8 s); an observed event plus the scheduled run time without matching, which lists a train twice unless it grows its own de-duplication and loses lent delays; a trainset-to-run roster, which does not exist.

### D8. The day type comes from the calendar alone

A service day's table is weekday, Saturday or holiday by the calendar (owner, 2026-10-16), though operators sometimes run another table on a substitute holiday (Seoul Metro ran its weekday table on 2021-08-16 and its holiday table on 2021-10-04 and 10-11). Rejected: inferring the table from live trains; fetching timetables from the KRIC API at runtime, which needs another key and turns a yearly change into a runtime dependency.

### D9. Public holidays come from the official calendar, never edited by hand

`src/calendar/` mirrors 한국천문연구원 특일 정보 (`getRestDeInfo`); the owner ruled out manual updates (2026-10-16). Rejected: packaged calendars (`@hyunbinseo/holidays-kr`, `@kyungseopk1m/holidays-kr`), which need a bump and a deploy for each new holiday, and `date-holidays` alone, which misses temporary holidays and election days. Every calendar holiday is a no-service day for a holiday-respecting service: the owner confirmed that the 인자셔틀 and the commute shuttle do not run on substitute, temporary or election-day holidays.

Amended 2026-10-24: skkuverse-crawler mirrors 특일 정보 into `public_holidays`, and `src/calendar/` reads that collection instead of syncing it (`src/calendar/calendar.document.ts`). No one edits it by hand.

### D10. A line marker's color is for the light background

`marker.color` is chosen for the app's white row; in dark mode the app adapts that one color. No dark-mode color is served: one color cannot serve both modes, and the bus badges need the same adaptation.

## Measurements

What the constants and rules of `src/subway/` were set from. Each line is a capture or a probe, not a promise.

- **Frozen and future arrival rows** (2026-10-17, 21:05–21:24 KST): every line 2 and line 3 arrival row was 27–50 s old, while one Suin–Bundang row kept its `recptnDt` for 663 s as its text advanced, so a row older than 180 s is frozen. The same evening 123 Shinbundang rows were dated 180–276 s ahead of the fetch, so a row dated more than 30 s ahead is not a reading of now.
- **Line 2 train numbers** (2026-10-17, 21:07 KST): 16 of 33 position rows led with another digit than the timetable's `2` (`3361` for `2361`), the last three digits and parity alike. Branch trains led with `1` or `5`, and `9` marks a temporary branch train in DarkTornado/subway's `topis.py`.
- **Repeated countdowns** (Hyehwa, 2026-10-09): each countdown (240, 150, 120 s) repeated for one to three minutes while the row's generation time advanced. Read from that time, an arrival drifted up to 125 s late (`kroad0129/metro`, `paceTable`).
- **Train map** (2026-10-16 20:45): each "moving" train was at the station before the one named, by the API at the same moment, and each "nearing" train was nearing or at the named station. On 2026-10-17 line 4's page had no train from 05:16 KST for 120 s (the window opens 05:00, the first train at a covered station is 05:34), so an empty line is tolerated for 30 min before it reads as changed markup.
- **Departures against estimates** (2026-10-17): every departure at Hyehwa came at most 82 s past the estimated one (96 trains). At Sungkyunkwan Univ., where Korail reports none, 17 of 85 trains were missing from the train map and lingered.
- **Accuracy record** (KR-1-P153, 2026-10-17): the arrived row came about 10 s after the approaching row's 30 s.
- **Scheduled runs without a row stop between**: the longest in `subway-timetables` revision 1 is 510 s, an express from Geumjeong to Sungkyunkwan Univ., which no upstream reliably reports in between. In revision 2 it is 600 s, the line 1 express from Gasan Digital Complex to Anyang (weekday 1909 and 1911, 2026-08-28 Korail xlsx).
- **Service window**: the official timetables hold each served platform's first and last trains from 05:07 to 25:00 on weekdays and 24:22 on holidays, in seconds after 00:00 KST of the service date, so a close past midnight is past 86400.
- **Two incidents behind the estimate rules** (the rules spec pins both):
  - 2026-10-17: no source reported express 1935 before it approached Sungkyunkwan Univ. at 16:38:53, 12.5 min late. It had been dropped at 16:29 and its estimates were 633 to 766 s early.
  - 2026-10-18: 2132 arrived at Jamsil at 10:21:18 and left at 10:22:49, 222 s early. With its sighting dropped as a likely number mismatch it borrowed 2130's delay, stayed listed at Jamsil and was served at Gangnam at 10:44:45 while it arrived there at 10:34:40.
- **Countdowns.** Which captured platforms publish one is pinned by `gives a countdown only on Seoul Metro's lines 1 to 4` in `src/subway/seoul-api/subway-seoul-api.mapper.spec.ts`; the counts here come from samples larger than the committed captures. Line `D1` sent `barvlDt` 0 on all 408 rows sampled 2026-10-17, line `8` at 잠실 on all 124 rows the same evening, and line `K1` at 정자 and 도곡 on all 248 rows. Line `8` also marked rows up to five stations away as arrived (`arvlCd` 1 on 119 of 124), so `arvlCd` is never read. Line `2`'s countdowns ran early at leads of 5 minutes or more: median +121 s over 23 trains, Saturday night 2026-10-17 (D5).
- **Station ids.** A row counts for a served platform only by its `statnId`, and a neighbor, which has none in the topology, by the name the API writes. In every row captured 2026-10-09 to 2026-11-10, 679 position and 166 arrival rows, both rules picked the same platform.
- **The whole-network call.** `realtimeStationArrival/ALL` is not used. Its documented form stops at 1,000 of about 2,356 rows, and its undocumented form answers about 1.9 MB every tick for some 47 rows.
- **Line `D1` direction.** At 정자, the end of the weekday short turns in both directions, a train's direction comes from the position row's `updnLine`, which lags a train leaving 광교 or 신사: 6 of 192 rows.
- **Tracked stretches (D6).** Each stretch reaches far enough that a train is seen at least 10 minutes before a served platform, the longest prediction horizon, or from where it starts. The one exception is line `2`'s inner circle, seen from 건대입구 8.5 minutes before 잠실: 성수, one station further, is where every inner-circle lap starts. The shortest view of a train from beyond each stretch, on revision 2 of `subway-timetables`:

  | Line | Stretch | Shortest view |
  | --- | --- | --- |
  | `1` | 병점 to 회기 | 12 min before 성균관대 northbound, the express included; 13 min before 종로5가 southbound |
  | `2` | 건대입구 to 구로디지털단지 | 12 min before 사당 on the outer circle, more before 강남 and 잠실; the inner circle as above |
  | `3` | 압구정 to 오금 | 13.5 min before 양재 and 30 min before 가락시장; toward 대화 every train starts at 오금 |
  | `4` | 수유 to 상록수 | 13 min before 금정 northbound, 13.5 min before 혜화 southbound |
  | `8` | 장자호수공원 to 모란 | 16 min before 잠실, 20 before 송파, 21.7 before 가락시장 and 27 before 복정; toward 별내 every train starts at 모란 |
  | `K1` | 왕십리 to 기흥 | 15.5 min before 도곡; 14 min before 정자 and 11.5 before 미금 from 기흥; 28.5 before 복정 |
  | `D1` | 신사 to 광교 | the whole line |

  청량리 is left out of line `K1`: no position row named it on 2026-10-18. The position rows and train-map pages of 2026-10-18, 2026-10-25 and 2026-11-10 named every added station as the topology does.

## Consequences

- Each source fails alone: the API, the train map and the calendar each degrade to the next source, never to an error.
- The train map can change or block us without notice; its fixture specs catch a format change only at the next deploy.
- A substitute holiday run on another table serves the wrong table that day, undetected.
- Line `2`'s long-lead countdowns stay 1–3.5 min early until the report justifies a correction.
- Each served train is the call of [ADR 0022](0022-journey-and-call-spec.md) (D2, D3), which owns the arrivals wire; `live`, `estimated` and `scheduled` are stored sources, served as the `provider`, `estimate` and `timetable` bases.
- An API row's time is taken as the moment the train's state changed. On line `1` that is not yet checked against the train map; the accuracy report measures it.
