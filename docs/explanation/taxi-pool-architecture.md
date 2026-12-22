---
title: Taxi Pool Architecture
type: explanation
status: draft
owner: spencer0124
last-updated: 2026-12-22
audience: internal
---

# Taxi Pool Architecture

> What `src/taxi-pool/` serves: the list of places a taxi-pool post can start from or end at, and nothing else of the taxi-pool board. Read it before you add, rename or retire a place.

## Context

A post on the board names a departure place and an arrival place, each picked from the same list. The app shows that list in three groups, 인사캠 (`hssc`), 자과캠 (`nsc`) and 지하철역 (`station`), and adds a fourth, 기타, where the user types free text; that text is the app's and is never part of the list. The board's posts, comments and participants live in a backend outside this repository, which stores a place by its id. This module owns only the list. The list is the `taxi-pool-places` dataset in the content database ([ADR 0013](../decisions/0013-runtime-data-in-mongodb.md)), written only by `npm run data`, which checks each push with `placesDataset`. `TaxiPoolRepository.findPlaces` reads it and `TaxiPoolService` serves it through `createDatasetLoader`. The route answers one Korean body in every language, so shared caches may keep it. The module has one flow, so its controller sits at the root.

| System | Gives | Enters at |
| --- | --- | --- |
| The content database | The `taxi-pool-places` dataset: each place's id, Korean label and group, in display order, checked at push by `npm run data` | `TaxiPoolRepository.findPlaces` |
| The taxi-pool backend | Nothing; it stores a place's id for both ends of a post, so an id is never renamed or reused | `GET /taxi-pool/places` |
| skkuverse-app | Nothing; it reads the list once for both pickers and groups it by `group` | `GET /taxi-pool/places` |

## Glossary

| Term | Means | Derived from | Not |
| --- | --- | --- | --- |
| place (`Place`) | One place a taxi ride can start from or end at: a stable id, a Korean label and its group | the dataset's `places` entry | — |
| place list (`PlaceList`) | Every place of every group, in the order the dataset holds them | `TaxiPoolService.listPlaces` | — |
| place group (`placeGroup`) | The heading the app lists a place under: `hssc`, `nsc` or `station` | the dataset's `group` | — |
| place id | The key the taxi-pool backend stores on a post, for its departure and its arrival: lowercase letters, digits and hyphens, listed once | the dataset's `id`, checked by `REGISTRY_ID_RE` and `toDuplicatePlaceIdIssues` | — |

## Structure

```mermaid
flowchart LR
  dataset[("taxi-pool-places dataset")] -->|findPlaces, createDatasetLoader| service["TaxiPoolService"]
  service -->|TAXI_POOL_CACHE_CONTROL| route["GET /taxi-pool/places"]
```

## Invariants

- The list is checked at push (`placesDataset`: unknown keys, an id outside `REGISTRY_ID_RE`, a group outside `placeGroup`, a blank label, a repeated id) and parsed again at read (`storedPlaces`). `TaxiPoolService` keeps the read contract of `createDatasetLoader`: a push serves within `DATASET_CACHE_TTL_MS`, an invalid or failed reload keeps the last good list only within `DATASET_STALE_WINDOW_MS`, and with none, or once that window has passed, the route answers `503 TAXI_POOL_PLACES_UNAVAILABLE` without `Cache-Control`, never an empty list.
- The order of the dataset is the order served; the module sorts nothing. Each place carries its group, and the app groups by it.
- The list carries no free-text option and no per-user data; the app adds 기타 outside this list.
- A label is Korean only. The route is cached by shared caches (`TAXI_POOL_CACHE_CONTROL`), so it never reads the request language.
- Only `TaxiPoolModule` binds the general limiter, on `/taxi-pool`.

## Open questions

None.

## Related

- [ADR 0013](../decisions/0013-runtime-data-in-mongodb.md): runtime data in the content database
- [ADR 0010](../decisions/0010-server-architecture.md): the module shape
- [Edit runtime data](../how-to/edit-runtime-data.md#edit-the-taxi-pool-places): changing the places
