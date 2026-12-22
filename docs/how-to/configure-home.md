---
title: Configure the Home Screen
type: how-to
status: accepted
owner: spencer0124
last-updated: 2026-12-22
audience: internal
---

# Configure the Home Screen

> How to change what `GET /ui/home` serves: the banner carousel at the top of the app's home screen and the mini-app sections under it. The same carousel also runs on the campus tab's sheet ([Campus banners](#campus-banners)), and the transit tab's order is a third dataset ([Transit layout](#transit-layout)). Each change is a push with `npm run data`, served within a minute and with no deploy.

## Overview

The layout is the `home-layout` dataset in the content database ([ADR 0013](../decisions/0013-runtime-data-in-mongodb.md)), edited only with `npm run data` ([edit-runtime-data.md](edit-runtime-data.md)). A push is validated with the server's own code before anything is written, so a bad layout is refused at your terminal instead of served. The structure rules are in `src/ui/home/ui-home.schema.ts` (the carousel's in `src/ui/ui.schema.ts`), the checks against the mini-app registry in `src/ui/home/ui-home.rules.ts`, run against the `miniapps` dataset stored in the database the push targets, and the served shape in `src/ui/home/ui-home.wire.ts`. Every api replica serves a push within 60 seconds; the app may keep the old response for its 5-minute `Cache-Control` on top of that.

The layout has two kinds of section, drawn in the order they are listed:

- **`banner_carousel`**: pages that rotate automatically.
  - `aspectRatio` is width ÷ height and applies to every page (1–6).
  - `autoRotateSec` is the number of seconds each page stays up. Use `0` for no rotation, otherwise a whole number from 2 to 30.
  - `items` is the list of pages:
    - `{ "type": "image", ... }` is an uploaded picture. It can have an action and an optional `startAt`/`endAt` window.
    - `{ "type": "default" }` is where the app's own built-in banner goes. Leave it out to hide that banner, and move it to change its position. It may appear at most once.
- **`tile_grid`**: an optional `title` plus `tiles`, drawn four to a row. Each tile has a `kind` that says where its name and icon come from:

  | `kind` | Fields | Name and icon from | Tap |
  | --- | --- | --- | --- |
  | `miniapp` | `id` | The mini-app registry (the `miniapps` dataset) | Opens the mini app |
  | `game` | `id` | The app's own config for that game | Opens the game, hosted or bundled |
  | `link` | `id`, `title`, `icon`, `actionType`, `actionValue` | The tile itself | Runs the action |

  - A `miniapp` id must be registered. A `game` id must be listed in the `games` dataset of the database you push to, or be in `BUNDLED_GAME_IDS` (`src/ui/home/ui-home.constants.ts`).
  - A `link` tile is for anything that is neither, such as an app screen. `icon` is `{ "kind": "emoji", "emoji": "…" }` or `{ "kind": "media", "url": "…" }`, and the action follows the banner rules below.
  - A tile id may appear only once on the screen, whatever its kind.

Text (`alt`, `title`) is written as `{ "ko": ..., "en"?: ..., "zh"?: ... }`, and `ko` is required. The server picks one language per request, and `Vary: Accept-Language` is already set.

**`GET /miniapps` still serves each mini app's `order` and `hidden`.** When you move a mini app between sections, keep its `hidden` in the `miniapps` dataset meaningful.

## Prerequisites

- What [edit-runtime-data.md](edit-runtime-data.md) lists for `npm run data`: a `.env` from `npm run env:pull`, and your `git config user.email`.
- Upload access to the media origin, kept outside this repository (only needed to add an image).

## Steps

### Edit the layout

Every change below is an edit to the `data` of a working file, made the same way:

```bash
npm run data -- pull home-layout            # writes .data/dev/home-layout.json
# edit its "data"
npm run data -- push home-layout --dry-run  # the diff, nothing written
npm run data -- push home-layout --note "<why>"
```

Try it on `_dev` first, then make the same edit in production with `--prod` on each command; the production push prints the diff and asks you to confirm. A push that is refused names each path and writes nothing ([Troubleshooting](#troubleshooting)). `history home-layout` and `rollback home-layout <revision>` undo a change the same way.

### Add a banner image

1. **Prepare the image** at the slot's aspect ratio, because the app crops with `cover`. About 2160 px wide is enough; the slot is roughly 1030 px wide on a 3x phone.
2. **Upload it first** to the media origin (`MEDIA_ORIGIN` in `src/infra/origins.ts`), under a key such as `home/banners/<slug>-<first 8 hex of its sha256>.jpg`. A push refuses an `imageUrl` off that origin (`isMediaUrl`), but nothing fetches the URL, so a key with no object behind it becomes a blank page on every phone. Never overwrite an object; a new image takes a new key (same rules as [festival photos](configure-map-overlays.md#author-a-festivals-places-sheet)). Check that `curl -sI <imageUrl>` answers 200 with the image's type before you push.

3. **Add the item** to the carousel's `items` in the working file:

   ```json
   {
     "type": "image",
     "id": "<slug>",
     "imageUrl": "https://media.skkuverse.com/home/banners/<slug>-<hash>.jpg",
     "alt": { "ko": "…", "en": "…" },
     "actionType": "miniapp",
     "actionValue": "eskara-2026",
     "endAt": "2026-10-03T00:00:00+09:00"
   }
   ```

   - `actionType` is `miniapp` (a registered mini-app target), `external` (an https URL), `webview` (a page on our web view), or `route` (an in-app path). Omit both fields for a banner that does nothing when tapped.
   - `startAt` is inclusive and `endAt` is exclusive. Both need an explicit offset. Filtering happens on every request, so a banner ends on time without a deploy. The only lag is the response's 5-minute `Cache-Control`.

4. Push it ([Edit the layout](#edit-the-layout)).

### Campus banners

`GET /ui/home/campus` serves a second carousel as the only section of the campus tab's sheet. It is the `campus-banners` dataset, a single `banner_carousel` object, not a layout, edited like the home layout:

```bash
npm run data -- pull campus-banners
# edit its "data"
npm run data -- push campus-banners --dry-run
npm run data -- push campus-banners --note "<why>"
```

The rules are the home carousel's (`src/ui/campus/ui-campus.schema.ts`, `src/ui/campus/ui-campus.rules.ts`), with two differences:

- **Images only.** `{ "type": "default" }` is refused, because the campus sheet has no built-in banner for it to stand for.
- **No empty slot.** When every image is outside its window, the section is left out of the response, and the sheet has no section at all.

Add a banner the way [Add a banner image](#add-a-banner-image) describes, with keys under `campus/banners/`, then push `campus-banners`. The slot is 6:1. Make banners about 2400 × 400. A push refuses a banner whose `miniapp` target the registry does not hold, naming its `actionValue` path. The response sends a 5-minute `Cache-Control`.

To take a banner set down, set each banner's `endAt` to the end: an empty `items` is refused at push, a closed window is not. To show closed banners again for a UI test, move `endAt` in `_dev` only.

### Transit layout

`GET /ui/home/transit` serves the transit tab's sections in the order of the `transit-layout` dataset: which bus groups, subway stations, links and groups each section holds. The texts of a bus group or station still come from the code; the layout only places them. Edit it with `npm run data -- pull/push transit-layout`, as above. Its rules are in `src/ui/transit/ui-transit.schema.ts` and `src/ui/transit/ui-transit.rules.ts`.

A push is checked against your checkout's bus groups and served stations: it must place each exactly once, a group's children counted, and name no other. A group meant to be hidden keeps its place and uses its visibility in the bus config.

A section may carry `"campus": "hssc"` or `"campus": "nsc"`; one without it belongs to both campuses. The app shows a tagged section only while the user's campus is that one.

A bus item may carry one line of its own, which the app draws under the card's subtitle in its warning color. Put it on the item with `mark`, a text in the three languages (`ko` is required, `en` and `zh` are optional, and a language without one shows `en`, then `ko`):

```json
{ "kind": "bus", "groupId": "campus", "mark": { "ko": "오늘은 운행하지 않습니다", "en": "No service today" } }
```

To set it, pull `transit-layout`, add `mark` to the item, and push; to take it down, delete the `mark` key and push. Nothing ends a `mark` on its own, so the push that removes it is part of the job. Both pushes reach every replica within a minute, and the app may keep the old response for its 5-minute `Cache-Control` on top of that. Try the edit on `_dev` first, as [edit-runtime-data.md](edit-runtime-data.md) describes.

- **One line.** An item with a `mark` shows it in place of the "timetable not posted" line the card shows while the school has not posted its timetable. With no `mark`, that line is back.
- **Where it goes.** A bus item at the top of a section or inside a group. A group's `visibleWith` takes only `kind` and `groupId`, and a subway or link item takes no `mark` (a link has its `subtitle`).
- **Deploy first.** Deploy this change before you push a layout with a `mark`. A server from before it parses the stored layout strictly, refuses the new revision as invalid (`ui.transit_layout.invalid`) and serves no `mark`; once the last good layout leaves its stale window, or with none, `/ui/home/transit` answers `503 TRANSIT_LAYOUT_UNAVAILABLE`.

Bus groups and stations come from the code, so a deploy can change them while the stored layout stays. The order matters:

- **Before a deploy that adds a bus group or a station:** push, from that deploy's checkout, a layout that places it. Until the deploy lands, the old replicas leave the new item out and log `ui.transit_layout.item_left_out`.
- **Before a deploy that removes one:** run `npm run data -- check --prod` from that deploy's checkout, then push the layout without it, just before or just after the deploy. In between, the removed item is unplaced on the old replicas (`ui.transit_layout.unplaced`) or left out on the new ones; both are logged and neither is a `500`.

### Rearrange the grids

Edit the `tile_grid` sections: reorder tiles, move a tile to another grid, add a grid, or add or remove a `title`. To add a new mini app, push it to the `miniapps` dataset first and wait a minute (see [register-a-miniapp.md](register-a-miniapp.md)), since a push refuses an id the target database's registry does not have.

The `home_tiles` grid starts with the map's four permanent chips (건물지도, 건물코드, 분실물, 문의하기) from `BASE_CHIPS` in [`src/map/layer-set/map-layer-set.constants.ts`](../../src/map/layer-set/map-layer-set.constants.ts), with the same ids, titles and served actions. This is a convention, not a check: no push refuses a layout where the two differ, so when you change one, change the other. The games follow in the same grid: a second grid reads as a new section. The Hall of Fame card stays under the first grid that holds a game.

### Add a link to an app screen

Add a `link` tile:

```json
{
  "kind": "link",
  "id": "campus-map",
  "title": { "ko": "…", "en": "Campus map" },
  "icon": { "kind": "emoji", "emoji": "🗺️" },
  "actionType": "route",
  "actionValue": "/(tabs)/campus"
}
```

Link only to a route the installed builds have: check the app's tagged builds first ([ADR 0026, D3](../decisions/0026-keep-no-record-of-app-api-use.md)).

### Show a mini app's live feed

Add a `miniapp_feed` section where the card should sit:

```json
{
  "type": "miniapp_feed",
  "id": "eskara_feed",
  "miniAppId": "eskara-2026",
  "title": { "ko": "에스카라 실시간 소식", "en": "ESKARA live updates" },
  "limit": 3
}
```

The entries come from `GET /miniapps/:id/notifications` (cached per replica), not from the layout. `miniAppId` must be registered; `title` is optional; `limit` is 1–10 and defaults to 3. Remove the section to take the card down; no deploy is needed.

## Troubleshooting

- **A push prints `REFUSED`**: each line names a path and what failed. Common causes are a misspelt key (unknown keys are refused), a mini-app id missing from the registry, an id placed in two grids, or an emoji icon that is not exactly one emoji. Nothing was written.
- **A tile or section is missing, and the log has `ui.home_layout.item_left_out`**: the stored layout names something the running code cannot serve, usually a mini app a deploy removed. The server leaves that item out (and a grid it empties), serves the rest, and logs each item once per pair of layout and registry revisions with its `path`. Push a layout without it; a `miniapps` push that removes a mini app is refused while a stored layout names it ([register-a-miniapp.md](register-a-miniapp.md#remove-a-mini-app)). A tile pushed in the minute after its mini app's registry push is left out until the replica reads the new registry.
- **`/ui/home` answers 503 `HOME_LAYOUT_UNAVAILABLE`**: the replica has never read a good layout. `ui.home_layout.missing` means no `home-layout` dataset exists in that database (create it with `push --create`); `ui.home_layout.invalid` names the stored revision and each issue, which happens when a deploy's schema rejects stored data (run `check --prod` before such a deploy). A replica that had a good layout keeps serving it for 24 hours instead, logging `cache.reload_failed`. Each line repeats at most once a minute, with `suppressed` counting the ones held back, and a replica with no good layout reads again only once a minute, so a fixing push is served within 60 s.
- **A banner shows in dev but not in production**: its `startAt`/`endAt` window is evaluated on the server's clock. Remember the offset in the window.
- **`/ui/home/campus` answers 503 `CAMPUS_BANNERS_UNAVAILABLE`, or `/ui/home/transit` 503 `TRANSIT_LAYOUT_UNAVAILABLE`**: as for the home layout, with `ui.campus_banners.*` or `ui.transit_layout.*` lines. Create the dataset with `push --create`, or fix the stored revision the log names.
- **A banner or a transit item is missing, and the log has `ui.campus_banners.item_left_out` or `ui.transit_layout.item_left_out`**: the stored data names something the running code does not serve, such as a mini app, bus group or station a deploy removed. Push the data without it.
- **A bus group or station never shows on the transit tab, and the log has `ui.transit_layout.unplaced`**: a deploy added it and the stored layout does not place it. Push a layout that places it ([Transit layout](#transit-layout)).

## Related

- [edit-runtime-data.md](edit-runtime-data.md): every `npm run data` command, conflicts and rollback.
- [register-a-miniapp.md](register-a-miniapp.md): the `miniapps` dataset the grids reference.
