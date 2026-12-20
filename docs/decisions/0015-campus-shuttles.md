---
title: Campus Shuttle Timetables and Arrival Estimates
type: adr
status: accepted
owner: spencer0124
last-updated: 2026-12-20
audience: internal
---

# 0015. Campus Shuttle Timetables and Arrival Estimates

> What the code cannot say about the 인자셔틀 and the 자과캠 통학셔틀: what the bus and transit wire must not break in installed apps, where each stop and time came from, and why the arrival estimates use the providers and the bus-lane model they do. Read it before you change a schedule screen field or a transit item kind, a shuttle's stops or timetable, or an estimate source. Accepted 2026-10-22, for decisions made from 2026-10-08 to 2026-10-22; how it works is [bus architecture](../explanation/bus-architecture.md).

## Context

- The app's parsers copy only the fields they know. An unknown `screenType` parses as realtime, so the schedule screen renders empty; a smart `status` other than `active`, `suspended` or `noData` renders an error card; the old transit tab opens the bus realtime screen for any `action.route` it does not know. The Flutter 3.4.0 and RN 3.5.0 builds take no OTA.
- The chartered buses carry no GPS, and the school publishes no travel times (관리팀, 2026-10-08), so a directions API is the only source of an arrival time.
- No directions provider routes over the 경부고속도로 bus lane: NAVER and TMAP both price 경부 at general-lane speed.

## Decision

### D1. The wire grows by optional fields and new routes, never by new values

- **Schedule groups** gain only optional fields, an absent field meaning v1 behavior, and no new `screenType` or smart `status`. So a timetable's start and end is an effective range on its pattern: an `upcoming` status would break old builds, and `suspended` reads 운휴 before a first run.
- **A response whose shape must change becomes a new route** beside the frozen one, as `/ui/home/transit` does beside `/ui/home/transitlist`, whose `data` is a bare array.
- **A transit `link` item** targets only a webview, a mini app, an external URL or a route every build of the tab has. A native screen gets its own `kind`: a route a build lacks opens expo-router's unmatched-route screen.
- **The 강남·양재 entries keep their `notes`** ("양재역 07:45", "양재역 먼저 하차") for builds that do not read `stopTimes`.
- **Every served entry has an `index`**, which the app requires: an override entry stored without one is served with its position, counted from 1 (amended 2026-12-18).
- **A day's `display` may take a new value** (amended 2026-12-20, owner decision): `notPosted`, `upcoming` and `ended` join `schedule`, `noService` and `hidden`, each day stating the one state the app renders and never works out (D9). No compatibility path is kept for an installed build that does not know them: it draws such a day as it draws any unknown `display`. The smart `status` set above and the other rules of this decision are unchanged.

### D2. A route is a service, a direction a route type, and a row one bus run

Rejected: services per direction (the 등교 tab would interleave five stations, and "next" would point at another station's bus); ten route × direction services (too many tabs); five groups, one per route (the owner rejected five near-identical cards); a route type per boarding stop (on the simulator, eight rows for four buses, each marked "1대", read as eight buses).

### D3. Stops and times are the school's, with these owner choices

- **인자셔틀.** Every run, 학부대학 included, uses the spots in the 관리팀 answer of 2026-10-08 ("셔틀버스 승하차 장소는 동일하게 운영"), not the different wording of the 학부대학 notice of 2026-08-28 (owner, 2026-10-09). `hakbu` stays a route type for its own times and lost-and-found contact. The second 인→자 drop-off, 복지회관 앞, is left out (owner). Drop-off times stay `null`.
- **통학셔틀.** The times are the school's 2026-10 pilot notice with its 등교 corrections of 2026-10-07, confirmed by its draft of 2026-10-08. The draft's 배차 column gives one vehicle per run, so `busCount` is 1; "8~10대 투입" is the fleet. The 하교 양재 arrival is the 강남 one minus five minutes, the gap on the 등교 runs (owner, 2026-10-08), until the school says which stop its arrival time is for. The 등교 drop-off is `nsc-n-center`, the first campus drop point, so its estimate is the arrival there (owner, 2026-10-17).

### D4. Stop photos are NAVER street view captures, checked by hand

A stop can switch to our own photo. Each semester someone checks each stop's panorama on the NAVER Map site and re-captures any NAVER has reshot. NAVER's internal panorama APIs are never automated: its terms forbid automated collection.

### D5. A Seoul pole's stop id carries the `seoul-` prefix

A bare ARS number would collide with GBIS 정류소번호, also five digits, once GBIS stops are served. Rejected: `stId`, which is TOPIS-internal and not printed on the pole.

### D6. Predictions come from TMAP; live and fixed values come from NAVER

A prediction is a TMAP 타임머신 forecast for the run's own departure time; a live value is NAVER Directions 5 real-time, which takes no departure time; the fixed value is a fresh NAVER value at the scheduled departure, when the bus enters the traffic NAVER reports.

Rejected: Kakao Mobility future directions (a partner contract, and its terms forbid caching); Google Routes (no driving directions in Korea); our own medians of NAVER samples (the owner preferred one forecast value); a TMAP value in the timetable file (TMAP's 24-hour term); NAVER at departure only (nothing before the bus leaves, when riders look).

NAVER's storage terms are unconfirmed. If they restrict keeping a value, shorten `LIVE_LIFE_MS` and drop D8's reuse.

### D7. 인자셔틀 runs in lane hours take the bus lane

- **Evidence.** Car estimates ran 10–30 minutes longer than riders' trips (fixed values of 83.9 and 115 minutes on 2026-10-16). NAVER routes 인→자 via 우면산터널, 과천 and 의왕 whatever its `cartype`; forcing 경부 with waypoints made it worse (+6 to +12 minutes on NAVER, +14 on TMAP). On the corridor on a Friday at 20:35, 광역버스 GPS took 17 minutes 신갈JC→서초IC where NAVER said 25–28, and 18 southbound where NAVER said 21–22; 한국도로공사 data gave the bus lane 66–86 km/h at Friday 18:00 where TMAP priced the general lanes at 38–50.
- **Assumption.** The chartered bus always takes the lane in lane hours; the school has not confirmed it. A different answer changes `LANE_STRATEGIES` or the `bus-lane-corridor` dataset, not code.
- A run's model follows its departure time, never the tick's, so one run keeps one model from prediction to fix.
- The commute routes use the lane for 0–6% of their length (NAVER, 2026-10-17), so they stay `car`.
- A TOPIS outage pages as a live-job failure although values still serve: accepted, because the served quality drops to the car model.

### D8. The probe times the corridor from three 광역버스 routes, and predictions reuse last week

- The corridor is timed from TOPIS `getBusPosByRtidList` for routes 8800, 5000 and 5005, which cover 한남–신갈. Rejected: GBIS v2 and TAGO (our key is not registered, 403); `getArrInfoByRouteAllList` `traTime` (5–6 minutes above observed times, and it shares the Jongro quota pool); routes 5100 and 5001B (they join at 양재 or 죽전; adding them is a data change).
- A bus-lane run's prediction is the fixed value of the same slot in a recent week, which already carries the lane and the slot's city traffic, costs no call and removes the 10–30 minute jump from predicted to live.
- Deferred: a TMAP forced route plus a time-of-day profile from the stored spans, once about four weeks of spans exist.

### D9. A day resolves from the term records

Added 2026-12-18; rewritten 2026-12-20, when skkuverse-crawler began to publish one record per school posting and term.

- **Source.** skkuverse-crawler publishes each shuttle subject's facts (`shuttle.campus`, `shuttle.commute-<line>`, `shuttle.hssc`) as term versions in `content_terms` of `MONGO_DB_NAME_BUS_CAMPUS`, in the shape of the vendored `contracts/consumed/shuttle-revision.schema.json`: one document per school posting and term, named by academic year and kind (`semester1`, `summer`, `semester2`, `winter`), with a `version` that rises with each change to it; the highest version of a term is live, and none changes once inserted. A record's `facts` hold the posting's `title`, the `dates` it states (null when it states none; the commute postings do), and each service's weekday patterns of runs. `src/bus/shuttle-facts/` reads them through a zod mirror that `__tests__/contracts/shuttle-revision.test.ts` holds against the vendored schema.
- **Until a subject publishes**, its services serve the stored `bus_schedules` patterns exactly as before. Once it publishes, they read only its term records: a stored pattern is never a fallback, because it would serve a timetable the school has replaced. A version the mirror refuses is logged as an error (`bus.shuttle_revision.refused`) and passed over for the term's next older one, so every replica serves the same last good version; a term with none good left answers `503 BUS_SCHEDULE_UNAVAILABLE` for its own dates only, and a version that cannot say its term refuses the whole subject. A read that fails keeps the last good read, as a dataset's does ([ADR 0013, D6](0013-runtime-data-in-mongodb.md)).
- **Operation.** Each service declares in `SERVICE_CONFIG` whether it runs `continuous`ly (the campus shuttles run every term) or for `fixed-term` dates (the commute shuttles run for the dates their posting states), and a continuous one the weekdays it usually runs. We declare it because the school's page never says it. The type makes a continuous service that has ended unrepresentable.
- **Order.** A date override first, then a public holiday or school rest day, then the timetable of the date's own term, which the calendar names ([ADR 0021](0021-academic-calendar.md)). An override still wins over a term record, so an override written while nothing was published keeps serving until it is deleted.
- **Each day states one `display`**, which the app renders and never works out:
  - `schedule`: the term's runs, numbered from 1. A weekday the posted term's patterns leave out is `hidden`: the smart view drops it and the week view still serves it.
  - `notPosted`: a continuous service whose term has no record, on the weekdays it usually runs (any other weekday is `hidden`). No run, one notice that names the term from the data ("학교에서 아직 2027년 1학기 시간표를 공지하지 않았어요") with a `link` to the page the school posts on. Nothing is served from another term: carrying the previous vacation's runs forward was dropped, as a timetable the school has not posted is not the school's.
  - `upcoming`: a fixed-term service before its record's first date: that record's runs and a notice with the start ("10/19(월)부터 운행"), so the rider can read the timetable before it starts.
  - `ended`: a fixed-term service after its last record's last date: no run, the `schedule.ended` notice, on every day. The smart view stays `active` and opens on it, since the ended state is a day.
  - `noService`, with the rest day's `label`, as before.
  A fixed-term service matches a record only inside its dates, and a continuous one by the date's term alone.
- **Lists.** The home bus cards and the stop list leave an ended service out (amended 2026-12-18): a card once every service its screen lists has ended, a stop once every shuttle route that stopped there has. Only a fixed-term service ends. A continuous service whose term has no record keeps its card, and `/ui/home/transit` marks the bus item with `mark` ("시간표 공지 전"), once every service its screen lists is `notPosted` for today's term, on any weekday. A subject that has not published, or whose content cannot be read, leaves a service unmarked and unended.
- Rejected: serving the most recent earlier term's runs for a term not posted yet, with a `basis` on each run and a "지난 방학 시간표" note, which showed runs the school had not posted; a day field naming the term it serves, since the notice already names it.

## Consequences

- A screen type, status or transit kind an installed build lacks ships only as an optional field or a new route until those builds are gone (`/app/config` `minVersion`).
- The next semester's timetable or stop edit starts from D3's sources and owner choices, not from the 학부대학 notice or the "8~10대" answer.
- The estimates rest on two unconfirmed facts, the bus-lane route (D7) and NAVER's storage terms (D6); either answer is a constant or dataset change.
