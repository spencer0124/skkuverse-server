---
title: Configure Map Overlays
type: how-to
status: accepted
owner: spencer0124
last-updated: 2026-12-20
audience: internal
---

# Configure Map Overlays

> Everything the map can draw, and how to add or change one — which tier you edit, whether it needs a deploy, and what to check when a shape does not appear. The wire is `src/map/map.wire.ts` and `src/map/config/map-config.wire.ts`; how the module works is [explanation/map-architecture.md](../explanation/map-architecture.md), and why it is shaped this way is ADRs [0028](../decisions/0028-map-overlays-one-schema-one-route-per-source.md), [0029](../decisions/0029-festival-places-and-hours.md) and [0030](../decisions/0030-map-layers-and-chips.md).

## Overview

An **overlay** is one drawable thing: a pin, a zone, a route line. Every overlay
carries a `kind` naming the renderer that draws it, and a `layerId` naming the
toggle it sits behind. Each overlay route serves one heterogeneous collection —
pins and shapes together — so a client draws the whole map with one fetch.

### What can be drawn

| `kind` | Drawn today | Authorable today | Geometry it carries |
| --- | --- | --- | --- |
| `marker` | Yes | Yes | GeoJSON `Point` |
| `polygon` | Yes | Yes | GeoJSON `Polygon` — exterior ring plus holes |
| `path` | Yes | Yes | GeoJSON `LineString` |
| `polyline` | No | No | `LineString` — a dashed variant, lower draw plane |
| `arrowheadPath` | No | No | `LineString` — direction arrows |
| `circle` | No | No | a centre and a radius in metres |
| `multiPath` | No | No | segments with per-segment colour, one shared progress |
| `groundImage` | No | No | an image pinned to a bounding box |

The first three are real end to end. The rest are **reserved** — written down in
[ADR 0028, D3](../decisions/0028-map-overlays-one-schema-one-route-per-source.md), with the arm, the
producer branch and the client component all still to build. See [Add a new overlay
kind](#add-a-new-overlay-kind) for what that costs.

> [!NOTE]
> A layer does **not** constrain geometry. One layer can hold pins, a zone and a
> route line at once, because the renderer is chosen per overlay by its `kind`.
> Whether to author one mixed layer or several separate toggles is a content
> decision you can change later without touching the wire.

### Which tier you are editing

The single most useful question before any change: **does this need a deploy?**

```text
  scripts/data/*.json ──► npm run <import> ──► Mongo ──► the overlay routes
       (repo, PR)                              (ops, live)      (60 s / 1 day TTL)

  .data/<target>/map-layer-sets.json ──► npm run data -- push ──► the festival's
       (git-ignored working file)        (ops, live in 60 s)      layers, chips, categories

  src/map/map.constants.ts       ──► the permanent layers
       (repo, PR + deploy)
```

| To change | Edit | Deploy? |
| --- | --- | --- |
| A booth, zone or line's position, title, hours, buttons | the sheet, then re-import | No |
| Add or remove a zone, a route line, a footprint | the sheet, then re-import | No |
| A Jongno bus route's line | nothing: the bus module syncs it from TOPIS daily | No |
| Take the whole festival down now | the activation's `enabled` flag | No |
| Add a festival, or change its layers, chips or camera | its layer set in `map-layer-sets`, with `npm run data` | No |
| A festival layer's colour | its layer set in `map-layer-sets` | No |
| Every festival layer's pin size, fill opacity, outline | `EVENT_LAYER_STYLE`, `EVENT_SHAPE_STYLE` in `map-layer-set.constants.ts` | Yes |
| A permanent layer's style | `map.constants.ts` | Yes |
| Which layer a booth category lands on | the layer set's category table (`itemDefaults`) | No |
| Whether a category is tappable | the layer set's category table (`itemDefaults`) | No |
| Add a permanent layer | `map.constants.ts` | Yes |
| Add a new `kind` | the type union and a producer | Yes |

## Prerequisites

- `MONGO_URL` and the DB names in `.env` — render it with `npm run env:pull`. The importers
  resolve the `_dev` suffix from `NODE_ENV` exactly as the server does, so an
  import with `NODE_ENV` unset writes to the dev database.
- A drawing tool that exports RFC 7946 GeoJSON: [geojson.io](https://geojson.io)
  is enough; QGIS and Google My Maps also work.
- Import commands are the `eventmap*` and `campus:shapes` entries in
  `package.json` (SSOT — do not memorise the flags, run with `--dry-run` first).

## Steps

### Add or edit a festival

A festival is three things, each written by its own tool, in this order:

1. **Its layer set**, in the `map-layer-sets` dataset: the layers, chips, list
   facets, camera and category table. Pull the dataset, add an entry to
   `layerSets` (or edit one), preview it, then push it:

   ```bash
   npm run data -- pull map-layer-sets
   # edit .data/dev/map-layer-sets.json: one entry per festival, each with its own layerSetId
   npm run data -- push map-layer-sets --dry-run
   npm run data -- push map-layer-sets --note "add spring-2027"
   ```

   A push is refused, naming the set's index and path, for any issue in any
   set: a chip naming a layer the set does not define, a category naming no
   layer, a layer id the base map already uses, or a `layerSetId` stored twice.
   Repeat with `--prod` for production ([edit-runtime-data.md](edit-runtime-data.md)).
   A stored set no activation names is dormant: nothing reads it.
2. **Its places**, in the eventmap database: `npm run eventmap:import` with
   `--file <sheet> --layer-set-id <layerSetId>`. A synthetic sheet, such as the
   committed festival one, is refused for production
   ([Load or remove a festival's places](#load-or-remove-a-festivals-places)). The import also creates the festival's
   activation, disabled.
3. **Its window**: open the activation with
   `npm run eventmap -- open --layer-set-id <layerSetId>`, `--prod` for
   production ([Run a festival](#run-a-festival)).
   Opening it is user-visible at once.

Within a minute of the push and the window, `/map/config` serves the
festival's layers and chips, with no deploy and no restart; the event routes,
which cache for five seconds more, follow within 65 seconds.

> [!WARNING]
> Close a festival's window before you remove its layer set. The tool cannot
> see the eventmap database, so it pushes a revision without the set, and the
> live festival leaves the map within a minute: the server logs
> `map.eventmap.activation_unservable` and serves the base map.

If a stored set fails the server's checks at read (a schema tightened by a
deploy), only that set is left out, logged as `map.layer_sets.invalid_set`
with its issues; the others keep serving. Run `npm run data -- check --prod`
from the new checkout before such a deploy.

### Load or remove a festival's places

`--file` has no default. With `NODE_ENV=production` the importer refuses a
sheet whose `_readme` calls it synthetic or that names an `example_club_`
handle, before it connects. The committed `scripts/data/eskara-2026-places.json`
is such a sheet and serves `_dev`; production imports the real sheet, kept
outside this repository.

```bash
# Check the sheet and report. Writes nothing.
NODE_ENV=production npm run eventmap:import -- --file <sheet> --dry-run
# Import. Creates the activation if absent, disabled, and never enables one.
NODE_ENV=production npm run eventmap:import -- --file <sheet>
# Also delete the places that left the sheet.
NODE_ENV=production npm run eventmap:import -- --file <sheet> --delete-missing
```

Nothing is written if any place is rejected. `--delete-missing` really
deletes: a cancelled place is removed from the sheet and then from the
database, so pass it only with a complete sheet.

Import at any time before the festival. `/map/config` advertises no festival
layer and `/map/overlays/event` serves no overlay until the window opens, so
places can sit on production unseen.

### Run a festival

`npm run eventmap` opens, checks and closes a layer set's window. It acts on
`<name>_dev` unless you pass `--prod`, and prints the target on its own line.

```bash
npm run eventmap -- status --prod
npm run eventmap -- open --prod --minutes <festival length in minutes>
npm run eventmap -- close --prod
```

1. Rehearse before the festival, not during it. `open` without `--minutes`
   opens a 15-minute window, which closes itself if you forget it.
2. For the festival, pass `--minutes` once with its whole length.
   `--no-expiry` leaves the window open until someone runs `close`. Use it
   only when no shipped app build can draw the layer set yet (check the
   shipped tree, not the branch), or for a long event whose end is truly
   unknown. While it is set, `status` prints `NO EXPIRY`.
3. To take the festival off the map (rain, a wrong sheet), run `close`. It
   needs no deploy. `/map/config` turns over within one
   `EVENT_CACHE_TTL_MS` (`src/map/map.constants.ts`), the overlay routes
   within two, and a device may keep a fetched event body for up to a minute.

`eventmap` never creates an activation: an unknown `--layer-set-id` is an
error, so import the places first.

### Replay a past festival on `_dev`

```bash
npm run eventmap:revive-dev                  # sync _dev to the committed sheet, open a 240-minute dev window
npm run eventmap:revive-dev -- --minutes 30  # a shorter window
npm run eventmap -- close                    # end it early (no --prod: _dev)
```

It refuses `NODE_ENV=production` and `--prod`. Only a local server reads
`_dev`, so point a dev build at it
([run-the-server-locally.md](run-the-server-locally.md)). Push the festival
versions of the `campus-banners` and `home-layout` datasets to `_dev` with
`npm run data` ([configure-home.md](configure-home.md)), with each festival
banner's `startAt` and `endAt` moved around the replay: a banner whose window
has passed is left out.

### Author a festival's places sheet

One file per layer set, `scripts/data/<layerSetId>-places.json`, with a
`places` list. The reader (`scripts/lib/map-places-file.js`) states every rule
and names the path of each error.

- A bare string is Korean only: `"title": "연합 주점"` is `{ "ko": "연합 주점" }`.
- Write a window that crosses midnight with the next day's date: a stall
  open 18:00 to 00:00 ends at `00:00` on the following morning.
- Every window must start inside a day of the layer set's `day` facet, or
  the place shows in no day tab. Never write the day on the place: the server
  puts a place in the day its window starts in.
- `order` is required. For a list the council orders per day, add
  `"orderByOption": { "day1": 3, "day2": 11 }`, one entry for every day the
  place is on; `order` stays the fallback and the pin tiebreak.
- Put `tag` filters under `facets` as option ids, `"facets": { "org": ["council"] }`.
  The import tests check each against the layer set.
- Occupants with no spot of their own stack under a head. Give them the
  area's one point, together with a head place that names the area. The
  head's category needs a higher `pinPriority` than theirs, and its `hours`
  must cover theirs ([ADR 0029, D4](../decisions/0029-festival-places-and-hours.md)).
- A page of a registered mini app is a `miniapp` action with its target,
  `"actionValue": "eskara-2026/eskara/wristband"`, not an `external` URL.
  The importer refuses a target the `miniapps` dataset on the same side does
  not register, and refuses to run with no registry stored there.
- A `webview` action stays root-relative (`/eskara/entry`); the server
  resolves it when it serves the place.
- A place's `detail` is the sheet a tap opens, shaped as `PlaceSheet` in
  `src/map/event-details/map-event-details.wire.ts`. Its reader refuses an
  unknown key at every level, so a misspelled key fails the import. Put the
  first `table` first when it is the point: the app shows the first table in
  the collapsed card and uses the first `image` as its hero.
- Upload each photo to the media origin (`MEDIA_ORIGIN` in
  `src/infra/origins.ts`) before you import: the reader checks the URL's text
  and never fetches it, so a key with nothing behind it is a blank image on
  every phone. Name the key after its content,
  `<layerSetId>/<purpose>/<placeId>/<nn>-<first 8 hex of its sha256>.jpg`, and
  never overwrite one: a new photo takes a new key.

### Author a festival's layer windows

A layer's `defaultVisibleWhen` windows are an ops choice, not a rollup of its
places' `hours`
([ADR 0030, D2](../decisions/0030-map-layers-and-chips.md)).

1. Make the windows of two layers in one chip group hand over rather than
   overlap: two crowded layers drawn at once is what the windows exist to
   prevent. Bounds are half-open, so `[11:00, 18:00)` and `[18:00, 00:00)` meet
   exactly.
2. Hand over around the whole clock. A gap between the last window and the
   first is a stretch when the map opens with neither layer drawn.
3. A place whose hours run past its layer's window is still one toggle or one
   chip away; do not stretch the window to cover it.

### Draw a festival zone or a route line

Festival geometry lives in the same sheet and the same collection as the booths,
because a zone is a place whose geometry happens to be an area.

1. Draw the shape in geojson.io and copy the **`geometry` object** out of the
   exported Feature — the `{"type": …, "coordinates": …}` half, not the whole
   FeatureCollection.
2. Add an entry to the layer set's sheet under `scripts/data/`. A shape carries
   `geometry` **instead of** `lat`/`lng`:

   ```jsonc
   {
     "id": "zone-main-stage",
     "category": "zone",
     "order": 5,
     "title": "메인 무대 존",
     "hours": [],
     "geometry": {
       "type": "Polygon",
       "coordinates": [[
         [126.9712, 37.2951], [126.9715, 37.2951],
         [126.9715, 37.2949], [126.9712, 37.2949], [126.9712, 37.2951]
       ]]
     }
   }
   ```

   The rule is **a coordinate you type is named; a coordinate you paste is
   GeoJSON.** A booth's position is hand-typed off a survey, so it stays
   `lat`/`lng`; a thirty-vertex ring comes out of a tool in `[lng, lat]` and is
   pasted verbatim. Transcribing one into the other is where a swap gets
   introduced. A place carries one form or the other — both, or neither, is a
   rejected sheet.
3. Make sure the `category` you used resolves to a layer. If it is new, add it to
   the layer set's category table with `npm run data` ([Add or edit a festival](#add-or-edit-a-festival)).
4. Dry-run the import, read the report, then run it for real.
5. The change is live within the event route's TTL. No deploy, no restart.

> [!NOTE]
> Ring orientation is not your problem. RFC 7946 wants the exterior
> counter-clockwise and the client's SDK wants the opposite; the server
> normalises on the way out, so paste whatever your tool produced.

### Draw permanent campus geometry

Building footprints, the campus boundary, walking paths — anything that is not
tied to a festival. Same shape of task, a different sheet and a different
collection (`campus_shapes` in the building DB), and it is **not** a field on
the `buildings` documents, which are a mirror of SKKU's own data.

1. Draw and copy the geometry as above.
2. Add an entry to `scripts/data/campus-shapes.json`:

   ```jsonc
   {
     "id": "bldg-2-footprint",
     "campus": "hssc",
     "layerId": "campus_geometry",
     "title": "수선관 외곽",
     "skkuId": 2,
     "order": 0,
     "geometry": { "type": "Polygon", "coordinates": [[ /* … */ ]] }
   }
   ```

   - **`layerId`** must name a layer in `BASE_LAYERS` (`map.constants.ts`).
     There is no category table on this side — permanent geometry has no need to
     invent one mid-festival.
   - **`skkuId`** is the building this outlines, so tapping the footprint opens
     the same sheet its number pin opens. Use `null` for geometry that is not a
     building — a boundary, a lawn, a path — which makes it a backdrop rather
     than a tap target. Absent is **not** the same as `null` and is rejected, so
     forgetting the field cannot silently remove a tap.
3. Run `npm run campus:shapes -- --dry-run`, then for real.

### Turn on the campus geometry layer

`campus_geometry` ships **inert** — it draws nothing and offers no toggle —
because it exists so campus shapes have a `layerId` to name, and nothing had
been drawn when it landed. Once there is geometry worth showing, flip two fields
on its entry in `map.constants.ts`:

```ts
defaultVisibleWhen: { kind: "always" },   // was { kind: "never" }
userConfigurable: true,                   // was false
```

That is a deploy. Until then the layer is the "defined but inert" quadrant that
`userConfigurable`'s contract calls out as meaningful — better than shipping a
control that does nothing.

### Change the HSSC shuttle line

The `hssc_route` layer draws the HSSC loop from `GET /map/overlays/transit`. Its
geometry is the `hssc-route-line` dataset, measured from the shuttles' GPS and
pushed with `npm run data`, no deploy ([ADR 0018, D9 and
D11](../decisions/0018-hssc-arrival-estimates.md)). Its
colour (SKKU green `003626`, white edge), its place on top of the Jongno lines
and its default (off) are its `BASE_LAYERS` entry in `map.constants.ts`: a
deploy.

### Change the Jongno route lines

The `jongro02_route`, `jongro07_route` and `jongro08_route` layers draw the
village bus lines from `GET /map/overlays/transit`. Their geometry is not
authored here: `src/bus/route-path/` syncs each line from TOPIS `busRouteInfo`
once a day into `jongro_route_paths`, writing a missing one at its first
trusted answer; no line is committed
([bus architecture](../explanation/bus-architecture.md)).

- **Colour, width, outline, zoom bounds:** the `style` of `ROUTE_LINE_LAYER`
  in `map.constants.ts`, one style for all three, the map's own green: a push
  of a route's card colour (`jongro-route-attributes`) leaves it alone, and
  the route test pins `4CAF50` for every route layer. A deploy.
- **Which line lies on top:** the layer order in `BASE_LAYERS`; a later layer
  draws over an earlier one, so `jongro07_route` comes after
  `jongro08_route` ([ADR 0028, D8](../decisions/0028-map-overlays-one-schema-one-route-per-source.md)).
- **On by default:** set `defaultVisibleWhen` to `{ kind: "always" }` on the
  layer. It is served with the next `/map/config`.
- **A line that did not update:** look for `bus.jongro.path_change_held` in the
  poller's log. A change of more than `MAX_PATH_CHANGE_SHARE_TO_APPLY` of the
  points or the length, a line of fewer than `MIN_PATH_POINTS_TO_TRUST` points
  or one with no station is held, never written
  (`src/bus/route-path/bus-route-path.constants.ts`). If the new
  line is right, write it into the route's document by hand; the next sync
  compares with what is stored.
- **A new Jongno route:** add it to `JONGRO_ROUTES` in `src/bus/bus.constants.ts`,
  push its attributes from that checkout
  ([edit-runtime-data.md](edit-runtime-data.md#edit-a-jongro-routes-card-or-seat-count)),
  then add its layer to `BASE_LAYERS`. The poller bootstraps its stations once a bus runs
  and the daily sync, which runs at the poller's start, writes its line.

### Make a category a backdrop

A shape that is drawn but not pressable — a 통제 구간 outline, a boundary —
is authored by setting `interactive: false` on its **category** in the layer
set's `itemDefaults`. It resolves to `tap: null` on the wire.

Per category, not per layer or per place: two categories may map to one layer,
so a single 구역 layer can hold tappable stage zones and an inert boundary. An
absent value means `true` — never fail closed — and a non-boolean is refused at
push rather than coerced, because `"false"` is truthy.

### Make a category's tap run a chip

A shape that stands for a whole list rather than one place — the 2026 food-truck
zone, whose trucks have no spots of their own — should open that list, not a
sheet. Set `tapChip` to a chip id on its **category**:

```jsonc
"food_zone": { "layerId": "eskara26_food", "pinPriority": 0, "tapChip": "eskara26_view_food" }
```

The wire carries `tap: { "kind": "chip", "chipId": … }`, and the app runs that
chip exactly as the chip row would. The details route serves no sheet for the
category. A push is refused for a `tapChip` naming no authored chip, and one on an
`interactive: false` category. Contract: `overlayTap` in `src/map/map.wire.ts`.

### Say a category's pins name an area, not a spot

When a category's places have no spot of their own — placed on the day,
stacked on one point for an area — set `locationAccuracy: "area"` on the
category. Absent means `"exact"`. Contract: `locationAccuracy` in `src/map/map.wire.ts`.

### Style a layer

Every style knob is optional; a layer sending none renders exactly as one that
never had the field. What each knob paints depends on the overlay drawn under
it, which is why `color` is the *primary paint* rather than three separate
colour fields:

| Knob | On a marker | On a line | On a polygon |
| --- | --- | --- | --- |
| `color` | pin tint | stroke | **fill** |
| `outlineColor` | — | outline | outline |
| `outlineWidth` | — | outline thickness | outline thickness |
| `fillOpacity` | — | — | fill alpha, 0–1 |
| `minZoom` / `maxZoom` | zoom bounds | zoom bounds | zoom bounds |
| `size`, `width`, `height`, `captionTextSize`, `zIndex` | pin geometry | width | draw order |
| `shape` | dot vs pin — **do not send** | — | — |

`shape` is the one knob in that table you should leave alone. A place marker
draws as a small dot and becomes a pin only while it is selected, and the client
owns that default: it reads an absent `shape` as `dotThenPin`, so every festival
layer already behaves that way. Sending `"dotThenPin"` back would freeze a
default that is meant to move with the app that draws it. The field exists only
to opt a single layer **out** — `"pin"` for a handful of landmark markers, where
a teardrop reads better and there is no density to relieve — and the server does
not currently declare it at all, so opting out means adding the member to
`MapLayerStyle` first. Never put a shape in `markerStyle`: that is a closed
allowlist on the client, and an unrecognised member falls through to the
building-number rendering.

Two of these are not optional in practice, and the reason is the client's own
defaults: its polygon overlay defaults `color` to **opaque black** and
`outlineWidth` to **zero**, so a zone shipped without `fillOpacity` and an
outline is a solid black blob with no border, hiding the booths inside it.
`EVENT_SHAPE_STYLE` in `map-layer-set.constants.ts` sets `fillOpacity` and
`outlineWidth` for every festival layer, and the fill takes the layer's colour.

Festival layer colours are authored per layer in the layer set, because a
category colour is content. The permanent layers deliberately send **no**
colour: the base map's palette is a design token that resolves per theme, and a
hex from the server cannot.

### Add a new overlay kind

Adding a `kind` is additive and non-breaking — an old client skips one it does
not recognise, dropping that overlay and never its layer or its siblings. Three
edits:

1. **The union** — a new arm on `MapOverlay` in `map.wire.ts`. Where
   RFC 7946 can express the geometry, embed it verbatim under `geometry`;
   invent a shape only where the spec genuinely cannot, and use named
   `{ lat, lng }` fields when you do, since there is no spec to conform to and a
   named object cannot be transposed by accident.
2. **A producer branch** — whichever mapper emits it (`map-campus.mapper.ts`,
   `map-transit.mapper.ts`, `map-event.mapper.ts`), plus its structural guard so a malformed document is skipped and
   counted rather than thrown.
3. **The client**, in the app repository. Until it draws the new `kind`, the
   overlay is served and skipped.

The three that cannot be geometry-tagged (`circle`, `multiPath`, `groundImage`)
are the reason the union is tagged on the renderer at all; the argument is in
[ADR 0028, D3](../decisions/0028-map-overlays-one-schema-one-route-per-source.md).

## Troubleshooting

Work top-down — the earlier entries are far more common.

| Symptom | Likely cause | Check |
| --- | --- | --- |
| Import rejected, nothing written | A rule in the sheet reader | Read the error list; every message names the exact path. Nothing is written when any row is bad, on purpose |
| Shape imported, never appears | `layerId` names no layer | The server logs a warn naming the id it could not resolve. Campus shapes must name a `BASE_LAYERS` entry |
| Festival shape imported, lands on the wrong layer | Its `category` is not in the category table | An unmapped category silently falls back rather than dropping the booth — check the table in the layer set (`npm run data -- pull map-layer-sets`) |
| Festival window open, the map shows the base layers only | The layer set is missing from `map-layer-sets`, was left out at read, or the dataset cannot be read | Grep the logs for `map.eventmap.activation_unservable` (its `reason` and `issues`) and `map.layer_sets.unavailable`; push a fixed set |
| Shape appears but cannot be tapped | The category is authored `interactive: false`, or a campus shape has `skkuId: null` | Both resolve to `tap: null`, which is the intended spelling for a backdrop |
| Zone renders as a dark blob covering the booths | Its layer has no `fillOpacity` | The client defaults the fill to opaque — see [Style a layer](#style-a-layer) |
| Zone has no border | Its layer sends `outlineWidth: 0`, as every festival layer does through `EVENT_SHAPE_STYLE` | Expected for festival zones; a border needs a style change and a deploy |
| Nothing on the campus route but a dozen buildings | The buildings collection read empty and the fallback engaged | The response is `no-store` in that state, so it self-heals; check the buildings sync |
| Every festival layer and overlay vanished | The activation window closed, or `enabled` is false | This is the kill switch working. It is a Mongo edit, not a deploy |
| A hand-edited Mongo document broke a shape | Nothing breaks — it is skipped and counted | Grep the logs for the skip warning naming its `_id` |
| Coordinates land in the sea | A `[lat, lng]` paste | The reader's range check catches a wholesale swap on the first vertex; a partial one is caught by the round-trip test over the committed sheet |

> [!WARNING]
> An import writes to whichever database `NODE_ENV` resolves to. Confirm the
> `database` line the importer prints before answering yes to anything — the
> scripts print it precisely so a production write is never a surprise.

## Related

- [decisions/0028](../decisions/0028-map-overlays-one-schema-one-route-per-source.md) — the overlay schema, the `kind` rules, the ring guarantees
- [decisions/0029](../decisions/0029-festival-places-and-hours.md) — festival places, hours and the pin ladder
- [decisions/0030](../decisions/0030-map-layers-and-chips.md) — layer flags, chips and list facets
- [explanation/map-architecture.md](../explanation/map-architecture.md) — why `src/map/` is shaped this way, and the order to read it in
- [docs/README.md](../README.md) — writing rules
