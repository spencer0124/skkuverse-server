---
title: The Building Detail Serves Floor Labels and the Building's Facilities
type: adr
status: draft
owner: spencer0124
last-updated: 2026-12-18
audience: public
---

# 0025. The Building Detail Serves Floor Labels and the Building's Facilities

> What `GET /building/:skkuId` adds for the app's redesigned building sheet: a department label for each floor and the building's facilities by floor. Also why the sheet's search inside one building needs no new route. Read it before you change the floor guide's data or add a building route.

## Status

Draft 2026-12-18. Nothing is implemented yet.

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
- **Building does not read `facilities` rows of `kind` `facility`.** These are the printers, cafes, stores, ATMs, vending machines and AEDs that SKKU lists in sisulList. The rows already carry SKKU's own category, the floor and search keywords. Only 69 of the 213 rows carry a room code. Joined by building and floor instead, these rows land on a floor that `spaces` lists:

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
- Each facility carries its id (`conspaceCd`), a fixed `kind` key, a label, its name, its floor and its `spaceCd`. The floor is the Korean floor name, which is the key of `floors[].floor.ko`, or `null`. The facility also carries SKKU's `keywords`.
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

- The detail leaves out `PC실`, because SKKU files lecture rooms and a cafe under that category.
- The join uses the building and the floor, not the room code. The room code would place about 40% of the rows on a room. The building and the floor place most of them on a floor, as the table in Context shows.
- The app shows the facilities in two places:
  - The facilities section lists each label and the floors where it is.
  - Each floor row shows one icon for each kind of facility on that floor, so a reader sees a printer without expanding the floor. A facility whose category the table above does not name has no icon and shows only in the facilities section.
- Measured on 2026-12-18, 88 floors hold a facility of a named kind, and no floor holds more than four named kinds.
- A building with no facility rows shows no facilities section. The sheet never says that a building has no printer, because SKKU's list can omit one.

### D3. The search inside one building filters the detail, and no new route is added

- The detail already returns every room of the building with no cap. The largest building has 801 rooms ([ADR 0006](0006-building-search-relevance-ranking.md)). With D2, the detail also returns the building's facilities and their keywords.
- The app filters this data on the device. It matches room codes by prefix first, then room names, then facility names, labels and keywords. It groups the results by floor.
- A tap on a room expands its floor and scrolls to the room, the same behavior as a tap on a hit from `GET /building/search`. A tap on a facility whose room code is on the floor acts as a tap on that room. Any other facility tap scrolls to its floor's row, which carries the facility's icon.
- A facility with no floor has no place on a floor, so the search leaves it out while the open question in Consequences stands.
- The search covers the floor guide and the facilities only. The calendar, the accessibility rows and the description are short, and a reader can see all of them on the sheet.

Rejected:

- **`GET /building/search` with a building filter.** It costs a round trip on each keystroke for data the device already holds.
- **A search over the whole sheet.** Notice titles and description sentences would mix into the results of a room code search.

## Consequences

- `src/building/catalog/building-catalog.wire.ts` gains `floors[].departments` and `facilities`. Both fields are additions, so the released apps ignore them. The produced contracts change and need `npm run contracts:export`.
- The catalog repository starts to read `facilities` rows of `kind` `facility`. When this lands, update the facility row in the glossary of [Building architecture](../explanation/building-architecture.md), which says that building does not read them.
- The detail grows by the facility rows. As of writing, the building with the most has 19.
- The sheet's layout and styling are the app's decision and live in the app's own records.
- Open:
  - The header's ring color comes from the HSSC floor map's line colors. A building outside that map needs a fallback color.
  - A facility with no floor cannot go on a floor. The facilities section could list it without a floor, or leave it out.
  - If department misreads grow, they need a small reviewed list of exceptions.
