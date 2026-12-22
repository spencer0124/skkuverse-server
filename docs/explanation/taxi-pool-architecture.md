---
title: Taxi Pool Architecture
type: explanation
status: draft
owner: spencer0124
last-updated: 2026-12-22
audience: internal
---

# Taxi Pool Architecture

> What `src/taxi-pool/` serves: the list of places a taxi-pool post can start from, and nothing else of the taxi-pool board. Read it before you add, rename or retire a spot.

## Context

The board's posts, comments and participants live in a backend outside this repository, which stores a spot by its id. This module owns only the list of spots. The list is the `taxi-pool-departure-spots` dataset in the content database ([ADR 0013](../decisions/0013-runtime-data-in-mongodb.md)), written only by `npm run data`, which checks each push with `departureSpotsDataset`. `TaxiPoolRepository.findDepartureSpots` reads it and `TaxiPoolService` serves it through `createDatasetLoader`. The route answers one Korean body in every language, so shared caches may keep it. The module has one flow, so its controller sits at the root.

| System | Gives | Enters at |
| --- | --- | --- |
| The content database | The `taxi-pool-departure-spots` dataset: each spot's id, campus and Korean label, in display order, checked at push by `npm run data` | `TaxiPoolRepository.findDepartureSpots` |
| The taxi-pool backend | Nothing; it stores a spot's id, so an id is never renamed or reused | `GET /taxi-pool/departure-spots` |
| skkuverse-app | Nothing; it reads the list and keeps the departure campus's spots | `GET /taxi-pool/departure-spots` |

## Glossary

| Term | Means | Derived from | Not |
| --- | --- | --- | --- |
| departure spot (`DepartureSpot`) | One place a taxi ride can start from: a stable id, the campus it is on and a Korean label | the dataset's `departureSpots` entry | — |
| departure spot list (`DepartureSpotList`) | Every spot of both campuses in the order the dataset holds them | `TaxiPoolService.listDepartureSpots` | — |
| departure spot id | The key the taxi-pool backend stores on a post: lowercase letters, digits and hyphens, listed once | the dataset's `id`, checked by `REGISTRY_ID_RE` and `toDuplicateDepartureSpotIdIssues` | — |

## Structure

```mermaid
flowchart LR
  dataset[("taxi-pool-departure-spots dataset")] -->|findDepartureSpots, createDatasetLoader| service["TaxiPoolService"]
  service -->|TAXI_POOL_CACHE_CONTROL| route["GET /taxi-pool/departure-spots"]
```

## Invariants

- The list is checked at push (`departureSpotsDataset`: unknown keys, an id outside `REGISTRY_ID_RE`, a campus outside the shared `campus` enum, a blank label, a repeated id) and parsed again at read (`storedDepartureSpots`). `TaxiPoolService` keeps the read contract of `createDatasetLoader`: a push serves within `DATASET_CACHE_TTL_MS`, an invalid or failed reload keeps the last good list only within `DATASET_STALE_WINDOW_MS`, and with none, or once that window has passed, the route answers `503 TAXI_POOL_DEPARTURE_SPOTS_UNAVAILABLE` without `Cache-Control`, never an empty list.
- The order of the dataset is the order served; the module sorts and groups nothing.
- The list carries no free-text option and no per-user data; whoever shows a free-text choice adds it outside this list.
- A label is Korean only. The route is cached by shared caches (`TAXI_POOL_CACHE_CONTROL`), so it never reads the request language.
- Only `TaxiPoolModule` binds the general limiter, on `/taxi-pool`.

## Open questions

None.

## Related

- [ADR 0013](../decisions/0013-runtime-data-in-mongodb.md): runtime data in the content database
- [ADR 0010](../decisions/0010-server-architecture.md): the module shape
- [Edit runtime data](../how-to/edit-runtime-data.md): changing the spots
