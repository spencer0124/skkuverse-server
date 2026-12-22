---
title: Taxi Pool Architecture
type: explanation
status: draft
owner: spencer0124
last-updated: 2026-12-22
audience: internal
---

# Taxi Pool Architecture

> What `src/taxi-pool/` serves: the places a taxi-pool post can start from or end at, and nothing else of the taxi-pool board. Read it before you add, rename or retire a place.

## Context

A post on the board names a departure place and an arrival place. The app offers the same list of choices for both ends and adds one more choice, 기타, where the user types free text. That text is the app's, and the list never holds it. The board's posts, comments and participants live in a backend outside this repository, which stores a place by its id. This module owns only the list, so a choice can be added or renamed without an app update.

The list is the `taxi-pool-places` dataset in the content database ([ADR 0013](../decisions/0013-runtime-data-in-mongodb.md)), written only by `npm run data`, which checks each push with `placesDataset`. `TaxiPoolRepository.findPlaces` reads it, and `TaxiPoolService` serves it through `createDatasetLoader`. The route answers one Korean body in every language, so shared caches may keep it. The module has one flow, so its controller sits at the root.

| System | Gives | Enters at |
| --- | --- | --- |
| The content database | The `taxi-pool-places` dataset: each place's id and Korean label, in display order, checked at push by `npm run data` | `TaxiPoolRepository.findPlaces` |
| The taxi-pool backend | Nothing. It stores a place's id for both ends of a post, so an id is never renamed or reused | `GET /taxi-pool/places` |
| skkuverse-app | Nothing. It reads the list once for both pickers and appends 기타 | `GET /taxi-pool/places` |

## Glossary

| Term | Means | Derived from | Not |
| --- | --- | --- | --- |
| place (`Place`) | One place a taxi ride can start from or end at: a stable id and a Korean label | the dataset's `places` entry | — |
| place list (`PlaceList`) | Every place, in the order the dataset holds them | `TaxiPoolService.listPlaces` | — |
| place id | The key the taxi-pool backend stores on a post, for its departure and its arrival: lowercase letters, digits and hyphens within the length `TAXI_POOL_PLACE_ID_RE` allows, listed once, and never `other` | the dataset's `id`, checked by `TAXI_POOL_PLACE_ID_RE`, `TAXI_POOL_APP_PLACE_ID` and `toDuplicatePlaceIdIssues` | — |

## Structure

```mermaid
flowchart LR
  dataset[("taxi-pool-places dataset")] -->|findPlaces, createDatasetLoader| service["TaxiPoolService"]
  service -->|TAXI_POOL_CACHE_CONTROL| route["GET /taxi-pool/places"]
```

## Invariants

- The list is checked at push and parsed again at read (`storedPlaces`). `placesDataset` refuses an unknown key, an id outside `TAXI_POOL_PLACE_ID_RE`, the id `other`, a repeated id, and a label that has leading or trailing whitespace, a line break, no text, or more code points than `MAX_TAXI_POOL_PLACE_LABEL_CODE_POINTS`.
- `TaxiPoolService` keeps the read contract of `createDatasetLoader`. A push serves within `DATASET_CACHE_TTL_MS`. An invalid or failed reload keeps the last good list only within `DATASET_STALE_WINDOW_MS`. With no good list, or once that window has passed, the route answers `503 TAXI_POOL_PLACES_UNAVAILABLE` without `Cache-Control`, never an empty list.
- The order of the dataset is the order served. The module sorts nothing.
- The list carries no free-text choice and no per-user data. The app adds 기타 itself, and the id `other` is kept for that choice.
- A label is Korean only. The route is cached by shared caches (`TAXI_POOL_CACHE_CONTROL`), so it never reads the request language.
- Only `TaxiPoolModule` binds the general limiter, on `/taxi-pool`.

## Open questions

None.

## Related

- [ADR 0013](../decisions/0013-runtime-data-in-mongodb.md): runtime data in the content database
- [ADR 0010](../decisions/0010-server-architecture.md): the module shape
- [Edit runtime data](../how-to/edit-runtime-data.md#edit-the-taxi-pool-places): changing the places
