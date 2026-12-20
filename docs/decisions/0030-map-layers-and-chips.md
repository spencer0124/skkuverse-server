---
title: Map Layers and Chips — Visibility Flags, Chip Groups and Lists
type: adr
status: accepted
owner: spencer0124
last-updated: 2026-12-20
audience: public
---

# 0030. Map Layers and Chips — Visibility Flags, Chip Groups and Lists

> Why a map layer carries two visibility flags and resolves its default on the device's clock, why chips ride inside `GET /map/config`, which layers a chip tap may change, why the reset chip is synthesised and says it is one, and how a festival's lists are filtered. Read it before you change a layer flag, a chip, the chip validator or a list facet. The wire is `src/map/config/map-config.wire.ts`; the base layers and chips are `src/map/map.constants.ts` and `src/map/layer-set/map-layer-set.constants.ts`.

## Status

Accepted, backfilled 2026-12-20. The decisions shipped before this record. Their reasons moved here from the map overlays reference when `docs/reference/` was deleted.

## Context

- A layer answers what is drawn. A chip answers where to look, and what should be on while you look there.
- Once booths became ordinary marker layers ([ADR 0028](0028-map-overlays-one-schema-one-route-per-source.md)), the festival's old chip row had no snapshot items left to filter. Chips in `/map/config` replace that row.
- A festival map is crowded: bars belong to the evening and booths to the day, and drawing both at once on one strip hides one behind the other.

## Decision

### D1. Two independent flags: when a layer starts on, and who may change it

`defaultVisibleWhen` says when a layer is on to begin with; `userConfigurable` says whether the user may change it. Each pair is meaningful, which is the bar for two flags side by side:

| Starts on | `userConfigurable` | Meaning |
| --- | --- | --- |
| yes | `false` | An always-on background layer |
| yes | `true` | An ordinary toggle |
| no | `true` | Opt-in: looked up when wanted, not carried on screen all festival |
| no | `false` | Defined but inert: a kill switch turned on by a config change alone |

Firefox ships the same shape as `{Value, Status}` and GeoServer as `enabled` and `advertised`.

`defaultVisibleWhen` is a tagged union of `always`, `never` and `scheduled` with at least one window. Rejected: a `defaultVisible` boolean beside a window list. `false` with windows contradicts itself, `true` with windows makes the boolean dead data, and an empty list is a second spelling of "no schedule". The same call was made twice before in this module: a chip action is tagged on `kind`, and a `status` beside `hours` was deleted because the two could contradict ([ADR 0029, D2](0029-festival-places-and-hours.md)).

### D2. The device resolves the default, on Korean wall-clock time

`defaultVisibleWhen` ships as authored and the device resolves it against its own clock. A server that answered "is it on now" would change the body by the second and cache nowhere; resolved on the device, `/map/config` stays one body with a stable ETag.

Its windows are wall-clock `HH:MM`, while a place's `hours` are instants. "Bars belong to the evening" is the same sentence on every day of every festival. Written as instants it would restate the festival's dates in a second place, and a date slip that touched only one of them would be silent.

The time zone guarantee of the instants still holds. The app takes the current minute from the epoch, `(Date.now() + 9h) % 86_400_000`, never from the device's local hour, so a phone set to New York still turns the bars on at 18:00 KST. A fixed +09:00 is exact: Korea has had no daylight saving time since 1988. A layer set's `timezone` must therefore be `Asia/Seoul`. It is an authoring guard only: no code reads it and it is not served, but a config that claims a zone the app cannot honour is refused instead of meaning something it does not say. As a free string it once accepted `"Asia/Seuol"`.

The app resolves a layer's visibility as:

```text
forced[id] ?? chipNarrowing[id] ?? userToggle[id] ?? defaultVisibleAt(layer, now)
```

and follows four rules:

1. An absent `userConfigurable` means `true`: never fail closed. GeoServer advertises a layer by default and Esri's `listMode` defaults to show, so an old client keeps every control it had and a new client never locks the map on an old server's answer.
2. The flag governs the control, not the layer. A non-configurable layer still draws, still opens from a deep link and is still served. QGIS says the same of `LayerFlag::Private`: flags are for the UI and prevent no API call. Nothing here is an authorization boundary.
3. A chip may not change a non-configurable layer either, since a chip tap is the user's change too.
4. The app shadows a stored toggle and never overwrites it. A preference survives a layer becoming non-configurable and comes back when it is configurable again. Writing the forced value into storage would destroy a choice the user cannot express while the control is hidden, and freeze a schedule the moment it was first read.

### D3. Chips ride inside `/map/config`

A chip's `layerIds` name layers. Served in the same body, the chips cannot disagree with the layer list: no app ever holds a fresh chip row and a stale layer list. Layers and chips share one activation read, so the window cannot close between them and leave chips pointing at layers the response no longer has. The app already fetches the body, so chips cost no request.

### D4. A chip narrows only its own chip group, which a layer declares

A narrowing chip changes only the layers that share the `chipGroupId` of the layers it names, and never a `userConfigurable: false` layer. That lets a festival chip swap the festival layers while the building layers stay drawn and stay the user's to toggle. Every festival layer's group is its layer set's id, so two festivals can never share a group; a base layer's group is `null`, out of every chip's reach.

Rejected:

- **Reading the group off `endpoint`.** Today the two agree, but `endpoint` is the app's cache key. Merging or splitting a route for network reasons would silently redraw the chip boundaries, and "tapping a stage chip hid the building numbers" would have no line of code to blame. Leaflet's grouped layer control takes an explicit `exclusiveGroups` option, and ArcGIS service metadata an `EXCLUSIVE=TRUE` flag on a group: group membership is a property of the layer, apart from where its data comes from.
- **A chip exclusive over every layer.** It turns the baseline off.
- **A purely additive chip.** It cannot give a clean single-purpose view.

A `layers` chip only turns on the layers it names and asks no group, so it may reach the base route lines. Only `BASE_CHIPS` may author one.

### D5. The reset chip is synthesised and says it is the reset

Each live festival's row opens with a reset chip built from the layer set, never authored. Its `layerIds` are the layers that come on by themselves, `always` and `scheduled`, never a `never` layer: the way back must not reach something the user never opted into. Derived from the layer definitions, it cannot drift from them; a hand-written copy of the ids is the parallel list that quietly stops turning one category back on. Its id is `<layerSetId>_all`, a wire rule the app may key on, since it logs chip taps by id.

`isReset` is on the wire because it stopped being derivable. A client used to recognise the reset chip by comparing its layers to the default-on ones, and with scheduled layers that comparison depends on the time of day: at 19:00 the reset chip no longer describes the default view. A reset tap clears the group's narrowing, so each layer falls back to `userToggle ?? defaultVisibleAt`; read as a narrowing, it would turn the bars on at noon. `layerIds` still names the group the reset may touch. `isReset` is `false` on every other chip rather than left out, for the same reason `icon` ships `null`.

### D6. A chip action is tagged on `kind`

A chip's action is a union on `kind` (`focus`, `webview`, `link`, `layers`), as `MarkerTap` is in this module. Rejected: the flat `actionType` plus string `actionValue` of the home screen's server-driven UI, which cannot carry a camera without JSON inside a string, a second parser on the wire. A `webview` action reuses the validator of the home screen's web view action, so there is one rule for a usable web view URL, and carries no title: the page a chip opens is titled by the chip. A `link` action carries the link shape the home tiles, banners and transit items use, checked and served by the same functions.

### D7. A single-layer chip has no label of its own

A chip over one layer reads as its layer, and the validator refuses a label on it. The chip row and the filter sheet named the same layer twice, and the copies drifted: until 2026-09-25 the food-truck chip sat over a layer the filter sheet called 먹거리, and a `Bar` pill over `Bars`. To rename such a chip, rename its layer. A chip over several layers has no such default and must carry a label.

A chip's camera is whole or absent, checked by the same `mapCamera` schema as the layer set's, so a chip that sets only `zoom` is refused instead of inheriting the other five fields. A chip camera exists because one chip's layers are not all in one place: a long north-south zone band otherwise ends under the bottom sheet.

### D8. Validation fails loud at a push and soft at a read

One validator returns every problem of a chip row against the catalogue it will be served beside. A push of `map-layer-sets` is refused on any of them. At read, a stored set that fails (a schema tightened by a deploy) is left out and logged, and while it is live `/map/config` serves the base map: the whole festival leaves the map instead of drawing from a category table the server could not validate. That cost is accepted. Building layers keep serving throughout. A bad base chip stops the boot, since only a pull request can fix it.

### D9. A list facet is defined once per festival and chosen per chip

"Day 1 / Day 2" means the same for booths, bars and trucks, so the layer set holds one `day` facet and each chip's `list` names the facets it shows and how it sorts. The server decides which options hold each place and ships the answer as the overlay's `facets`, so the app does no date arithmetic. A place is in the day its window starts in, so a bar closing past the cut-over stays on its night. Option ids are unique across the whole config, so an `orderByOption` key names one option without a facet prefix.

### D10. A festival is data, and its ids name it

Nothing that is not data names the festival: the route is `/map/overlays/event`, the tap kind is `event`, the chip group is the layer set id, and the layers, chips, labels, colors, camera, name and emoji are its `map-layer-sets` entry. Next year's festival is a new entry and new places, with no deploy. The layer and chip ids inside a set are festival-named by choice (`eskara26_bar`): a generic `event_bar` would carry a user's bar toggle into next year's festival, while a festival-named id lets a log line, a deep link or a bug report say which festival it means.

### D11. Tabs: a chip runs where its result shows

The map tab and the transit tab share one map, each through its own lens (app ADR 0022). A layer's or a chip's `tabs` names the tabs that show it, `["map"]` when absent. A chip whose result is on the map and that the transit tab lists names `opensIn: "map"`, so a tap there switches to the map tab and runs the chip. A `link` chip opens a page, so it names no `opensIn` and runs where it was tapped.

## Consequences

- The reserved `nearby` chip (markers within a radius of the device or the camera) stays additive. Its `origin` belongs on the wire because one chip may mean near me and another near what I look at. It cannot use the app's endpoint-keyed overlay hook: a URL with the position in it would make a new cache entry for every camera move, so it needs its own hook with a quantised key.
- The app's SDK splits the camera: `animateCameraTo` takes no tilt or bearing, and the declarative `camera` prop has no duration. A chip with zero tilt and bearing animates over its `durationMs`; any other chip animates at the SDK's pace. The server still sends the whole camera motion, so the SDK's limit is not baked into the wire.
