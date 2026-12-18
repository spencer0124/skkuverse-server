---
title: The Building Detail Serves Floor Labels and the Building's Facilities
type: adr
status: accepted
owner: spencer0124
last-updated: 2026-12-18
audience: public
---

# 0025. The Building Detail Serves Floor Labels and the Building's Facilities

> What `GET /building/:skkuId` adds for the app's redesigned building sheet: a department label for each floor and the building's facilities by floor. Also how `GET /building/search` searches inside one building for the sheet. Read it before you change the floor guide's data or the building search, or add a building route.

## Status

Accepted 2026-12-18. Implemented.

## Context

The app is redesigning its building sheet. The sheet shows these sections in this order, and a row of chips at its top jumps to each one:

| Section | What it shows | What it reads |
| --- | --- | --- |
| Header | The building's number, campus and name | `building`, served today |
| Calendar | This week's notice schedule entries placed in the building | `GET /v2/notices/places`, served today |
| Indoor map | The buildings connected indoors, and a crop of the HSSC floor map | `connections`, served today, and the app's own floor map |
| Floor guide | One row for each floor, lowest first. A connected floor links to the other building's floor | `floors` and `connections`, served today. The floor label and the facilities are new (D1 and D2) |
| Facilities | Each kind of facility and the floors where it is | New (D2) |
| Accessibility | Elevators, accessible toilets, ramps and parking | `accessibility.detail`, served today |
| Building info | The description | `description`, served today |

A floor row today says only how many rooms the floor has. The data has two gaps:

- **A room has no category.** In skkumap, a `spaces` document holds a floor, a room code and a name, and nothing else. Measured on 2026-12-18, rule-based categories left 45% of the 7,696 rooms as "other". Classifying every name would need a model step in the crawler and human review.
- **Building did not read `facilities` rows of `kind` `facility`.** These are the printers, cafes, stores, ATMs, vending machines and AEDs that SKKU lists in sisulList. The rows already carry SKKU's own category, the floor and search keywords. Only 69 of the 213 rows carry a room code. Joined by building and floor instead, these rows land on a floor that `spaces` lists:

| Facility | Rows | On a listed floor |
| --- | --- | --- |
| Printer and PC room | 62 | 47 |
| Cafe, store, convenience store and fast food | 31 | 30 |
| ATM | 20 | 13 |
| Vending machine | 41 | 39 |
| AED | 30 | 27 |

## Decision

### D1. A floor is labeled by its departments, else by its floor name

- The detail serves `floors[].departments`. This is the list of department names found in the floor's room names. A department name is the shortest match of `[가-힣A-Za-z]+?(학과|학부)`. One letter before `학과` is enough, so `수학과` and `화학과` count. The list puts the department with the most rooms first, breaks a tie by the lowest room code, and keeps at most two.
- The app shows the departments joined by `·`. When the list is empty, the app shows the floor name.
- The lazy match keeps `통계학과학과` from becoming one department. The pattern leaves out `전공`, because `전공` also matches inside `안전공학`.
- Measured on 2026-12-18, 104 of the 377 floors that have rooms get a label, with 98 distinct names. A shared office named `열린학과` reads as a department. The sheet accepts that misread.
- The rule runs on the server so that a fix ships with a deploy, not with an app release.

Rejected:

- **A classroom count (`강의실 n개`) or a room count (`공간 n개`).** A new student looks for the floor of their department, and a count says little that the expanded floor does not.
- **Regex categories as filter chips (`공부`, `프린트`, `학과사무실`).** Their categories need rules for each kind of name, and a chip filters little in a building with ten floors.
- **A model that classifies each distinct room name.** It needs a crawler enrich step and a review queue. It stays open as a later step if the department label proves too thin.

### D2. The detail serves the building's facilities by floor

- The detail serves `facilities`. It lists the `facilities` rows of `kind` `facility` whose `buildNo` is the building's.
- Each facility is `{id, kind, label, name, floor, spaceCd}`: its id (`conspaceCd`), a fixed `kind` key, a label, its name, its floor and its `spaceCd`.
  - `floor` is the Korean floor name, the key of `floors[].floor.ko` when `spaces` lists that floor. A row with no floor is served with `floor: null`.
  - A floor can be missing from `floors`: on 2026-12-18, 3 rows sat on a floor of a building with no rooms in `spaces`. The detail still serves them, after the listed floors.
  - The item carries no `keywords`. The search reads SKKU's `keywords` on the server (D3).
  - The list is ordered by kind (the order of the table below, with `other` last), then by the floor's place in `floors`, then by Korean name.
- The `kind` key and the label come from SKKU's category:

| SKKU category | Label |
| --- | --- |
| `프린트매니저`, `복사실` | 프린터 |
| `커피` | 카페 |
| `편의점` | 편의점 |
| `매점/문구` | 매점 |
| `ATM`, `금융` | ATM |
| `자판기` | 자판기 |
| `제세동기(AED)` | AED |
| `PC실` | Left out |
| Any other category | SKKU's category name |

- The detail leaves out the rows that `toFacilityKind` excludes, which are the rows of the category `PC실`, because SKKU files rooms of other kinds under that category. Measured on 2026-12-18, 39 rows carry the category `PC실` (`bizKind` `0513`). SKKU's `description` of these rows reads:

| Description | Rows |
| --- | --- |
| `PC실` | 26 |
| Library | 4 |
| Lab | 3 |
| Education room | 2 |
| Cafe (킹고까페) | 2 |
| Multimedia room | 1 |
| None | 1 |

- All 39 rows carry the same keywords, so the keywords cannot tell a PC room from the other rows either.
- The join uses the building and the floor, not the room code. The room code would place about 40% of the rows on a room. The building and the floor place most of them on a floor, as the table in Context shows.
- The app shows the facilities in two places:
  - The facilities section lists each label and the floors where it is.
  - Each floor row shows one icon for each kind of facility on that floor, so a reader sees a printer without expanding the floor. A facility whose category the table above does not name has no icon and shows only in the facilities section.
- Measured on 2026-12-18, 88 floors hold a facility of a named kind, and no floor holds more than four named kinds.
- A building with no facility rows shows no facilities section. The sheet never says that a building has no printer, because SKKU's list can omit one.

Rejected:

- **Deriving the labels of D1 and D2 in skkuverse-crawler and storing them.**
  - The crawler's stored field names are a contract between the two repositories (skkuverse-crawler `docs/decisions/adr-014-campus-map-ownership.md`, decision ②). A stored label would join that contract.
  - A floor label stored on a `buildings` document would go out on the public routes, as any added field does (same ADR, decision ⑩).
  - The label table, the two-department cap and the `PC실` exclusion are display rules. They changed three times in one design review, and each change to a stored label means rewriting the stored rows.
  - Deriving the labels at read time costs little. Measured on 2026-12-18 with Node on a laptop and synthetic room names at the real count, the departments of the largest building (801 rooms) take about 0.15 ms, and the facility labels take about 0.5 µs. A MongoDB read costs milliseconds.
  - The crawler is the right place for a later step that classifies room names with a model. D1 rejects that step for now and leaves it open.

### D3. `GET /building/search` searches inside one building when it gets `skkuId`

- `GET /building/search` takes an optional `skkuId`, the same id as `GET /building/:skkuId` (`src/building/search/building-search.schema.ts`). Before this decision the route took only `q` and `campus`.
- An invalid `skkuId` answers `400` `INVALID_ID`. A valid `skkuId` that no building has answers `404` `NOT_FOUND`, as the detail does.
- `campus` still applies, as an AND filter. A building outside the requested campus returns no rooms and no facilities.
- With `skkuId`, the response holds `buildings: []`, that building's rooms and its facilities:
  - **Rooms** rank by the tiers of [ADR 0006](0006-building-search-relevance-ranking.md) without the `buildingName` tiers (`inBuildingSpaceSearch` in `src/building/search/building-search.query.ts`). Inside one building, every room matches the building's own name. With those tiers, a search for the building's name returns rooms up to the weak cap. Measured on 2026-12-18, `수선관` inside 수선관 returned 100 rooms, the weak cap.
  - **Facilities** are the building's `facilities` rows of `kind` `facility`, as D2 reads them. A row matches when the keyword is a case-insensitive substring of its name, its label or one of its `keywords`. The search leaves out the rows that `toFacilityKind` excludes (`PC실`) and the rows with no floor. A hit is `{id, kind, label, name, floor, spaceCd}`, and its `floor` is bilingual, as a room hit's floor is. Hits are ordered by kind, then floor, then name.
  - `meta.facilityCount` is the number of facility hits.
- Without `skkuId`, the search stays as it was, apart from `facilities: []` and `meta.facilityCount: 0`.
- A room hit already carries its floor (`spaces[].items[].floor` in `src/building/search/building-search.wire.ts`). A facility hit carries its floor too, so the app draws both under floor headings.
- The app sends the request and draws the hits. It holds no matching rules.
- A search inside one building keeps the row caps of ADR 0006 (`SPACE_SEARCH_LIMIT` and `SPACE_WEAK_LIMIT` in `src/building/search/building-search.rules.ts`). A room code prefix falls in the strong band, whose cap is above the largest building's 801 rooms. A code prefix search in one building is never cut.
- A tap on a hit works as follows:
  - A room hit expands its floor and scrolls to the room.
  - A facility hit whose room is listed on its floor acts as a room hit.
  - Any other facility hit scrolls to its floor's row, which carries the facility's icon.
- A facility with no floor has no place on a floor, so the search leaves it out while the open question in Consequences stands.
- The search covers the floor guide and the facilities only. The calendar, the accessibility rows and the description are short, and a reader can see all of them on the sheet.

Rejected:

- **Filtering on the device.** The ranking rules of ADR 0006 would exist twice, and the global and the in-building results could disagree. The app should only draw. Filtering on the device has one advantage, results with no network wait. This decision gives it up and accepts one request for each debounced keystroke.
- **A search over the whole sheet.** Notice titles and description sentences would mix into the results of a room code search.

## Consequences

- `src/building/catalog/building-catalog.wire.ts` gains `floors[].departments` and `facilities`. Both fields are additions, so the released apps ignore them.
- The search's query schema (`src/building/search/building-search.schema.ts`) gains `skkuId`, and its wire (`src/building/search/building-search.wire.ts`) gains the facility hits. The parameter is optional, so the released apps are unaffected.
- The produced contracts change with both wires and need `npm run contracts:export`.
- The catalog and the search repositories read `facilities` rows of `kind` `facility`, and parse each with `facilityDoc`. The glossary of [Building architecture](../explanation/building-architecture.md) names the facility kind and a floor's departments.
- The detail grows by the facility rows. As of writing, the building with the most has 19.
- The sheet's layout and styling are the app's decision and live in the app's own records.
- Open:
  - The header's ring color comes from the HSSC floor map's line colors. A building outside that map needs a fallback color.
  - A facility with no floor cannot go on a floor. The facilities section could list it without a floor, or leave it out.
  - If department misreads grow, they need a small reviewed list of exceptions.
  - The search without `skkuId` could also cover facilities.
  - A room name hit falls in the weak band of ADR 0006, which `SPACE_WEAK_LIMIT` caps. A broad name search inside a large building could be cut. No real query has been measured against that cap.
