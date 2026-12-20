---
title: Festival Places — One Document per Place, Hours Judged on the Device
type: adr
status: accepted
owner: spencer0124
last-updated: 2026-12-20
audience: public
---

# 0029. Festival Places — One Document per Place, Hours Judged on the Device

> Why a festival booth is one `places` document with a list of opening windows, why the server sends no open or closed status, how the app picks one pin when places share a coordinate, why an unknown category still draws, and why the festival's on/off window lives in its own collection. Read it before you change `MapPlaceDoc`, the hours, the pin ladder or the activation. The storage types are `src/map/map.document.ts`; authoring and the window are [configure map overlays](../how-to/configure-map-overlays.md#run-a-festival).

## Status

Accepted, backfilled 2026-12-20. The decisions shipped before this record. Their reasons moved here from the event places and map overlays references when `docs/reference/` was deleted. The importer (`scripts/import-eventmap-places.js`, `scripts/lib/map-places-file.js`) and the window script (`scripts/eventmap-window.js`) keep their own reasons in their headers.

## Context

- The first festival map had three tiers and a publish pipeline: `places` (plots) joined to `sessions` (one occupancy interval each) and `activations`, materialized every 60 s into versioned, per-language snapshots served as immutable.
- One session per interval made a booth open on both festival days two documents, so the app listed every place twice with nothing on the card to tell the rows apart: 28 `bar` documents over 18 real bars. The plots were scoped to a day as well (`nsc-daybooth-01`, `nsc-nightbar-d1-02` and `nsc-nightbar-d2-03` sat on one coordinate), so the map needed a clock filter to stay legible.
- A coordinate is shared on this map for one reason: one spot is used by different occupants at different times. The west strip held booths from 11:00 and bars from 18:00 on the same stalls.

## Decision

### D1. One document is one place

One `places` document is one booth, one bar or one toilet, not a thing on a day. The days are its `hours`. The snapshot tier, the materializer, their routes and the idea of a plot apart from its occupant are gone. A place's `_id` starts with its layer set, so two festivals may each hold a `bar-01`, and an id read off a deep link says which festival it belongs to.

### D2. `hours` is a list of instants, and no status is stored or served

`hours` is every window the place is open, as absolute instants. An empty list means always open, and only that. Every window has a start. Its end is `null` while unannounced (a wristband booth closes when the artist stage does), which the app prints as `14:00~`; the start still gates it. The server never invents an end: the activation takes the whole festival off the map.

No `status` is stored or served. A status was a cache of the arithmetic over `hours`, and caching it made two null bounds mean opposite things depending on a sibling field: an always-open toilet and a rain-cancelled truck. A cancelled place is deleted from the sheet, not flagged, which leaves `[]` free to mean one thing.

Instants mean a device's time zone setting cannot change the answer. A device whose clock is wrong gets a wrong answer, and that is accepted. The map keeps telling the truth on a dead network.

### D3. Hours never decide what is drawn

The app does not hide a marker outside its windows. Hours are shown and filtered on. Hiding pins by the clock was the old map's workaround for the day-scoped plots; layers and chips ([ADR 0030](0030-map-layers-and-chips.md)) now decide what is on. A deep link opens a place whatever its hours.

### D4. One pin per coordinate, and open comes first

The server drops, merges and filters nothing by the clock. It sends every place of the live set, and the app keeps one pin per coordinate, choosing by:

1. open now;
2. then the highest `pinPriority`;
3. then the next to open;
4. then the lowest `order`, then `id`.

Openness comes first because a shared coordinate means occupants at different times. With `pinPriority` first, the operations desk would spend 11:00 to 18:00 hidden behind a bar that is shut, because `bar` outranks `booth` on a number that cannot see the clock. `pinPriority` still decides between two places open at once, a stage over a toilet. Step 3 points an overnight map at the stall that opens next. A place that loses the pin keeps its list row.

The ladder cannot resolve two places open at the same moment on the same point: the loser would never be drawn. That is a data error, so `never puts two places with overlapping hours on one coordinate` in `__tests__/nest/map/map-places-import.test.ts` refuses it in the committed sheet. It fired in 2025, when the booth sheet numbered two booths "2" and two "4", each pair surveyed as one point with identical hours; the fix was two coordinates about 1.3 m apart.

The one sanctioned stack is a group under a head. The 2026 food trucks had no plots: the student council places them along one road on the day and sent one point. All 17 share it with a head place whose `pinPriority` is higher and whose windows cover every truck's, so the pin always names the area, never one vendor on a spot it may not hold. A tap on the head runs the food-truck chip. A truck chosen from the list is drawn on its point, because the app ranks the selected place above the ladder.

### D5. A category the layer set does not map lands on the fallback layer

A place's `category` is an open string, so a new category next year is a data edit, not a deploy. The layer set maps categories to layers. A category it does not map resolves to `itemDefaults.fallback.layerId` instead of vanishing, because a booth missing from the map is not a failure anyone can see or report, while a booth in the wrong bucket is visible and fixable. The importer prints the distinct categories it is about to write for that comparison.

### D6. The activation window keeps its own collection

`activations` holds each layer set's window, apart from the `map-layer-sets` dataset. Rejected: moving the window into the layer set, which would make the live layer set a pure read and delete the error handling at the `/map/config` seam. A window in its own collection is a kill switch that needs neither a deploy nor a dataset push.

## Consequences

- A place shown twice, or a place that never wins its pin, is a sheet error that the import tests catch, not a rendering bug.
- A cancelled place must be removed from the sheet and imported with `--delete-missing`; there is no retired state.
- The server's window closes on the activation's clock, but a device keeps a fetched event body for up to a minute, so turning the map off takes about a minute to reach every device.
