---
title: Map Overlays — One Schema, One Route per Data Source
type: adr
status: accepted
owner: spencer0124
last-updated: 2026-12-20
audience: public
---

# 0028. Map Overlays — One Schema, One Route per Data Source

> Why every map layer draws one overlay schema, why each data source is one route that carries its pins, zones and lines together, how geometry and text reach the app, and how the wire stays readable by older app builds. Read it before you add an overlay kind, a field, a route or a cache rule under `src/map/`. The wire is `src/map/map.wire.ts`; how the module works is [map architecture](../explanation/map-architecture.md).

## Status

Accepted, backfilled 2026-12-20. The decisions shipped before this record. Their reasons moved here from the map overlays reference when `docs/reference/` was deleted.

## Context

- Before this contract, the festival shipped its own manifest, snapshot, cache and marker component beside the base map's: a second rendering system for the same picture. Umbrella ADR 0004, invariant 1, says a building and a booth are the same kind of thing, addressed the same way.
- The app's map SDK has four overlay components that draw one coordinate sequence in different ways: path, polyline, arrowhead path and multi-path. Three more have no RFC 7946 form at all: GeoJSON has no circle and no raster, and a `MultiLineString` has one properties bag, so per-part colors have nowhere to live.
- MongoDB's `2dsphere` index refuses an unclosed ring, a self-intersecting loop and a hole outside its exterior at insert. It stores a reversed ring without complaint.
- The app keys its overlay cache on the endpoint string, so two layers over one URL share one fetch and one cache entry.

## Decision

### D1. One overlay schema for every producer

The campus, transit and event producers all build the types in `map.wire.ts`, so a field cannot be added to one and forgotten in the others. Each combination of fields must mean something:

- A field only one kind can mean sits on that kind's arm of the union. `pinPriority` and `locationAccuracy` are marker-only: two overlapping zones are a design choice, not a collision, and a zone is an area by construction.
- A field with nothing to say is sent empty (`subtitle: null`, `fields: []`), never left out. An absent field is one more branch for the client.
- `placeId` is a string for every tap kind, a building's numeric id included, so there is one addressing scheme. The client narrows it to a number inside its building branch. A building number is the overlay's `text` on the number layer, not a separate `displayNo`.
- An event overlay's `placeId` is the place's own id, so two booths on one plot are two taps.

### D2. One route per data source, pins and shapes together

A zone is a place whose geometry is an area. A source's pins, polygons and lines ship in one collection tagged by `kind`. RFC 7946 puts no homogeneity constraint on a collection, and Mapbox, Leaflet, the Google Data Layer and NAVER's JS `Data` layer all take a mixed collection and dispatch per feature.

Layers over one source point at its one endpoint, and each layer keeps the overlays whose `layerId` names it. Two toggles over one source cost one fetch, so turning on a second layer is free at the network layer.

The cost: a client downloads a whole source even for the layers it has switched off. Campus is one fetch a day and the festival payload is small, so the trade holds. If a source grows heavy, split the source.

Rejected:

- **One route per geometry.** Two fetches to draw one festival, two activation reads that can disagree, and a tappable zone outside the query that backs the detail sheet.
- **A `?layers=` or `?category=` filter.** It splits the edge cache across every combination of toggles, and two layers over one source would download the same documents twice.

### D3. `kind` names the renderer, and it is an open enum

A tag that named the geometry could not tell the four line components apart. It would need a `renderAs` field beside the geometry, which is this union again, hidden where nothing validates it. Mapbox (an image is a source type), KML (`<GroundOverlay>`) and MapKit (a separate class) keep the shapes GeoJSON lacks outside the feature model for the same reason.

These kinds are reserved, not built, and each is an addition: `polyline` (dashes, cap and join), `arrowheadPath`, `circle` (a center and a radius), `multiPath` (per-part color) and `groundImage` (bounds and an image).

The rules for a client, which make adding a kind safe:

1. Skip an unknown kind and log a warning. Never fail the screen.
2. Skip only that overlay. Keep its layer and every sibling.
3. Adding a kind is not breaking; removing or repurposing one is. Google AIP-180 asks an open enum to say that it is open, and this sentence says so.
4. Model the kind with a `default:` that returns null, never an exhaustive switch that asserts `never`: that assertion turns an additive server change into a crash on an old build.

### D4. Geometry is RFC 7946, served as stored

A geometry is the same object in the ops sheet, in MongoDB and on the wire: `[longitude, latitude]` in WGS 84. No converter exists on the server. An axis swap can only come from a conversion, and swapped Seoul coordinates land in the Yellow Sea without an error, so removing the conversion is a stronger guarantee than guarding one. An off-the-shelf GeoJSON validator works at either end.

Polygon rings are closed and wound per RFC 7946 §3.1.6 on the way out (`toWirePolygon`). The rewind runs on read because `2dsphere` stores a reversed ring, because a read covers a hand edit in MongoDB that an import-time fix would miss, and because `scripts/` is CommonJS outside `tsconfig`, so an import-time fix would be a second copy of the shoelace. A rewind reorders positions and never changes one, so it cannot introduce a swap.

Rejected:

- **The SDK's winding on the wire.** The app's polygon overlay wants the opposite order, exterior clockwise, and warns that a wrongly wound ring may not receive taps. Sending that order under `"type": "Polygon"` would label invalid GeoJSON as GeoJSON. The reversal belongs in one tested client adapter, beside the `[lng, lat]` to `{ latitude, longitude }` rename it already does.
- **Calling the payload a `FeatureCollection`.** Three reserved kinds have no geometry, so the document could never be valid RFC 7946, and a generic consumer that trusted the label would draw it wrong. The key is `overlays`.

### D5. Text carries every language held, and actions ship complete

`text` carries every language the source holds. A building holds `ko` and `en`, an authored booth may add `zh`, and resolving one on the server would discard the rest and split the public cache by language. `en` falls back to `ko` on an empty string, because both writers of the buildings collection store a missing English name as `""`.

A `webview` action value is authored root-relative and resolved against `WEBVIEW_ORIGIN` before it ships: a relative string handed to a URL opener is the shape of an open redirect. A `route` value stays root-relative, because it reaches the app's own navigator, and a `miniapp` target ships as authored. A button whose value is wrong for its type is dropped and the place is served without it: a lost button is recoverable, a missing booth is not.

### D6. The sheet body is its own route

`GET /map/overlays/event/details` serves each tapped place's sheet. The overlay is read by the map, the list and the pin ladder; the sheet body by the sheet alone. Folding it into the overlay would ship every menu and photo to a client that only draws pins, and widen a type every renderer touches. It sits under `/map/overlays` on the same gate and minute as the pins, so a menu correction is live with a pin correction, and the module's rate limit covers it with no new entry.

Its two enums differ on purpose. A block `type` is open: a client drops a block type it does not know, alone, so a new type can ship here first. A sheet `kind` is closed, so a new kind ships only once the app's builds read it ([ADR 0026, D3](0026-keep-no-record-of-app-api-use.md)). A broken block or action is dropped alone and logged; the one outcome ruled out is a 500 that would take every sheet of the festival down.

### D7. Each route's cache follows how its source changes

- `/map/config` sets no `Cache-Control` and answers with the body's ETag. Its activation read is contained: a failed read serves the base layers, so a MongoDB error never fails the map's config, building layers included.
- `/map/overlays/campus` is cached a day: the university renames or renumbers a building, never during a session. Its fallback, served when the buildings read comes back empty, is `no-store`. The buildings read caches whatever it got, `[]` included, for five minutes, so a brief empty read during a reseed would otherwise pin the fallback map into every client and edge cache for a day, on a stable URL nothing can bust.
- `/map/overlays/event` is cached a minute. Its URL is stable, so it can never be immutable. A minute absorbs a festival-day burst and still puts an ops correction live before anyone walks there. Opening and closing times ride in the payload, so the window arithmetic needs no short TTL. The route is named for the mechanism, not the festival, so next year's festival changes no route and no client.
- `/map/overlays/transit` is cached an hour, a minute while a line is missing, and answers `503` when nothing was ever read, rather than an empty body a shared cache would keep.

### D8. Route lines share one green and are listed in draw order

Every Jongno route line is drawn in the map's village-bus green, never its stored card color. A color per route was tried and rejected by the owner. The dark-green edge keeps the line legible over parks and the campus, where a white edge or none washes out. Overlapping routes are told apart by tone, edge and direction arrows, as NAVER Map tells a route's two directions apart.

종로07 and 08 share about 60% of 07's line, and 07 must lie on top. A line carries no draw order, so `BASE_LAYERS` lists the layers in the order they stack, and the app adds them in that order. NAVER draws the later of two overlays with equal `zIndex` on top. Unverified on a device.

The stops TOPIS returns with each line are stored but not drawn: the place-dot marker ignores a layer's `zIndex`, so a stop caption could win over a building name. A stop layer waits for that app change.

### D9. A style knob fails toward the client's default

Every member of a layer's `style` is optional, and the client's parsers ignore keys they do not know. A layer that sends a knob an older build cannot read draws with that build's defaults; a layer that sends none draws exactly as one that never had the field. That symmetry makes a mixed fleet of app builds safe. This repository records only that direction of failure, never which knobs a given app build reads: that inventory belongs to the app and goes stale without this repository being opened.

## Consequences

- Adding an overlay kind, a field on one arm, or a block type is safe for older builds. Removing or repurposing any of them breaks builds in the field.
- The marker routes (`/map/markers/campus`, `/map/markers/event`) and the legacy `/map/overlays/:overlayId` handler are gone, not deprecated. The handler's `:overlayId` would have matched `/map/overlays/campus` and answered 404.
- The deep link is `<kind>:<placeId>`, the two fields of `tap`, so it cannot disagree with the marker it came from. Umbrella ADR 0004 still names the bare `?place=<id>` form, and its invariant 2 still speaks of a predicate node that no longer exists. Both need an umbrella amendment. The app owns which kinds its deep link accepts.
- A client must rewind polygon rings for its SDK.
