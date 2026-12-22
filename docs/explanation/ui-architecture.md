---
title: Ui Architecture
type: explanation
status: draft
owner: spencer0124
last-updated: 2026-12-22
audience: internal
---

# Ui Architecture

> What `src/ui/` serves under `/ui/home`: the home screen's sections, the campus sheet, the transit tab's layout and bus cards, and the scroll cards. Read it before you change a section, a banner, a tile, a transit item or one of those lists.

## Context

Ui writes nothing. It reads three datasets from the content database ([ADR 0013](../decisions/0013-runtime-data-in-mongodb.md)), `home-layout`, `campus-banners` and `transit-layout`, each validated at push and parsed again at read, resolves each per request in the request language, and serves two lists built from other modules and translations: the bus groups and the scroll cards. Each route is its own sub-module (`home/`, `campus/`, `transit/tab/`, `transit-list/`, `scroll/`). `transit/` holds the stored transit layout behind `UiTransitService`, which the tab flow reads, and `bus-group/` the bus groups both transit flows show, behind `UiBusGroupService`: the bus config's groups that are visible and have not ended, and which of them are not posted; the root binds the limiter and holds the banner carousel the home and campus flows share.

| System | Gives | Enters at |
| --- | --- | --- |
| The content database | The `home-layout`, `campus-banners` and `transit-layout` datasets, written only by `npm run data`, which validates each at push | `UiHomeRepository.findHomeLayout`, `UiCampusRepository.findCampusBanners`, `UiTransitRepository.findTransitLayout` |
| The mini-app registry | One snapshot of the stored `miniapps` dataset per request (`MiniappsService.current`), read only when the stored data names a mini app; the target grammar, the emoji check and the logo of a link tile, which read no data | `MiniappsService`, injected into `UiHomeService`, `UiCampusService` and `UiTransitService` |
| The bus groups | Each group's label, card, screen type and visibility; the transit layout is checked against their ids (`BusConfigService.listGroupIds`) | `BusConfigService.getBusGroups`, injected into `UiBusGroupService`, and `listGroupIds` into `UiTransitTabService` |
| The ended shuttle services | Which of the services a schedule group's screen lists are fixed-term and have no record covering today and none ahead ([ADR 0015, D9](../decisions/0015-campus-shuttles.md)), read once per request | `BusScheduleEndedService.listEndedServiceIds`, injected into `UiBusGroupService` |
| The not-posted shuttle services | Which of the services a schedule group's screen lists are continuous and have no record for today's term, on any weekday, read once per request | `BusScheduleNotPostedService.listNotPostedServiceIds`, injected into `UiBusGroupService` |
| The served subway stations | Each physical station's slug and title, and each of its lines' code, name, color and marker, from subway's registry | `SubwayStationsService.listStations`, injected into `UiTransitTabService` |
| moment-timezone | A bus group's KST dates and first-day time; a strict parse still reads `24:00` as the next midnight | `isBusGroupVisible` |
| The translations | The titles of the scroll cards | `t` in `src/infra/i18n.ts` |
| skkuverse-app | Nothing; it reads the routes | `GET /ui/home` and its siblings |

## Glossary

| Term | Means | Derived from | Not |
| --- | --- | --- | --- |
| home layout (`HomeLayout`) | The `GET /ui/home` body: a version and the sections the home screen draws in order | `toHomeLayout` over the `home-layout` dataset | `homeConfig` |
| section | One entry of a layout or sheet, told apart by `type`; the app skips a type it does not know | the config files | `widget` |
| banner carousel (`BannerCarousel`) | A rotating row of banners with an `aspectRatio` and an `autoRotateSec` | `toBannerCarousel` | `slider` |
| banner (`BannerImageRaw`) | One uploaded image in a carousel, with its `alt` text and an optional action | `bannerImageFile` in `ui.schema.ts` | — |
| default banner | The app's own built-in banner, placed by a `{ "type": "default" }` item on home only | the home layout | — |
| window | A banner's `startAt` and `endAt`, each with an offset; the banner shows from the first and stops at the second | `isBannerShowing` | `period` |
| tile (`TileRaw`) | One entry of a tile grid: a registered mini app, a game the app bundles, or a link with its own text and icon | the home layout | `shortcut` |
| link action | An `actionType` with its `actionValue`, checked by the type's rule | `isBrokenLinkAction` | — |
| mini-app feed | A home card showing the latest entries of one mini app's broadcast feed, fetched by the app | the home layout | — |
| left-out item | A tile, feed section or banner of the stored home layout that the running code cannot serve (an unregistered mini app, a broken link action or icon): not served, and logged once per pair of layout and registry revisions | `withoutUnresolvedItems` over `toHomeLayoutIssues` | — |
| left-out banner | A banner of the stored campus carousel whose action the running code cannot serve, such as a mini app the registry revision read no longer holds: not served, and logged once per pair of banner and registry revisions; a carousel left with none is left out | `withoutUnresolvedBanners` over `toCampusBannerIssues` | — |
| left-out transit item | A transit item of the stored layout that names a bus group or station the running server does not serve, or a link that no longer resolves; a group whose `visibleWith` is the fault is left out whole. Not served, and logged once per pair of layout and registry revisions | `withoutUnresolvedItems` over `toTransitLayoutIssues` | — |
| unplaced group or station | A bus group or served station the stored layout does not place: not served, never added to a section, and logged once per revision; a station with no campus ([ADR 0022, D7](../decisions/0022-journey-and-call-spec.md)) is never unplaced, for no section is its | `isUnplacedIssue` | — |
| campus sheet (`CampusSheet`) | The `GET /ui/home/campus` body: the campus carousel while a banner shows, else no section | `toCampusSheet` over the `campus-banners` dataset | `campusConfig` |
| transit layout (`TransitLayout`) | The `GET /ui/home/transit` body: a version and the transit sections the transit tab draws in order | `toTransitSection` over the `transit-layout` dataset | — |
| transit section | One `item_list` of the transit layout: an id, a title (null when the layout gives none, and the app draws no header), an optional `campus` (`hssc` or `nsc`; absent means both, and the app shows a tagged section only while its campus is selected) and its transit items; one left with no item is not served | `toTransitSection` | — |
| transit item | One row of a transit section: a `kind` (`bus`, `subway`, `link` or `group`) naming its referent, and the id, title and subtitle every kind carries; a bus, subway or link item carries an action, and a bus, link or group item an icon | a bus group, a served station, a link or a group written in the `transit-layout` dataset | — |
| group item | A `group` transit item: a box the app folds and unfolds, with its own title, subtitle and icon, its initial state and the bus, subway or link items it holds, each served as at the top of a section; it holds no group and carries no action | `toGroupTransitItems` over the `transit-layout` dataset | — |
| initial state | A group item's `initialState`, `collapsed` or `expanded`, written in the layout with no default and served as written: how the app first draws the box | the `transit-layout` dataset | — |
| visible with | A group's `visibleWith`, one bus group of its own section, written as its `kind` and `groupId` alone and never with a `mark`: the group shows only while that bus group does, and the field is never served | `toGroupTransitItems` | — |
| station row | A `subway` transit item: one physical station by its slug, titled with its station suffix, with a null subtitle (its markers name its lines), and `lines`, each line's code, name, color and marker (its one-character text in the request language and its color), in place of an icon; it opens `/subway?station=<slug>` | `SubwayStationsService.listStations` | — |
| bus group card | One bus group as the transit tab lists it: its card and the screen a tap opens. A card whose screen lists services leaves the list once every one has ended; a realtime group's never does. A card whose services are all not posted stays, and the tab's item says so in its `mark`, unless the layout writes a `mark` of its own under that bus item | `toBusGroupCard`, `withoutEndedBusGroups`, `toNotPostedBusGroupIds` | `busItem` |
| scroll card (`ScrollCards`) | One of the three cards `GET /ui/home/scroll` sends | `toScrollCards` | `scrollItem` |
| registry (`MiniAppRegistry`) | What the mini app checks read: at push the target database's stored `miniapps`, per request the snapshot `MiniappsService.current` returns; data that names no mini app is checked against the grammar alone (`toGrammarOnlyRegistry`) | `MiniappsService` | — |

## Structure

```mermaid
flowchart LR
  dataset["home-layout dataset"] -->|UiHomeRepository, parsed; left-out items dropped| home["UiHomeService"]
  campusDataset["campus-banners dataset"] -->|UiCampusRepository, parsed; left-out banners dropped| campus["UiCampusService"]
  registry["MiniappsService"] -->|resolveLogo| home
  registry -->|target checks| campus
  bus["BusConfigService"] -->|bus groups| shown["UiBusGroupService"]
  schedule["BusScheduleEndedService"] -->|ended service ids| shown
  notPosted["BusScheduleNotPostedService"] -->|not-posted service ids| shown
  shown -->|shown bus groups| transit["UiTransitListService"]
  transitDataset["transit-layout dataset"] -->|UiTransitRepository, parsed| stored["UiTransitService"]
  registry -->|link checks| stored
  stored -->|the stored layout, left-out items dropped| layout["UiTransitTabService"]
  layout -->|served group and station ids| stored
  bus -->|group ids| layout
  shown -->|shown bus groups| layout
  stations["SubwayStationsService"] -->|served stations| layout
  clock["Clock"] -->|now, for each window| home
  home -->|UI_CACHE_CONTROL| r1["GET /ui/home"]
  campus -->|UI_CACHE_CONTROL| r2["GET /ui/home/campus"]
  transit -->|meta busListCount| r3["GET /ui/home/transitlist"]
  scroll["UiScrollService"] -->|meta itemCount| r4["GET /ui/home/scroll"]
  layout -->|UI_CACHE_CONTROL| r5["GET /ui/home/transit"]
  r1 --> homeScreen["app: HomeScreen"]
  r2 --> campusScreen["app: map tab campus sheet"]
  r3 -->|builds before the transit layout| transitTab["app: transit tab"]
  r5 --> transitTab
```

What the app reads, from `home/home.schema.ts`, `map/campus-sheet/campus-sheet.schema.ts` and `transit/layout.schema.ts` under `skkuverse-app/apps/mobile/src/features/`:

| Field | App use |
| --- | --- |
| `/ui/home` `sections` | `HomeScreen` draws each in order; a section of an unknown type is skipped |
| `/ui/home` banner `alt`, `actionType`, `actionValue` | `HomeBannerCarousel`: the screen-reader label and the tap |
| `/ui/home` tile `kind`, `id` | A `miniapp` tile joins the registry the app holds, a `game` tile the games it bundles; an unknown kind is dropped |
| `/ui/home` feed `miniAppId`, `limit` | `MiniAppFeedSection` fetches that many entries of the mini app's feed |
| `/ui/home` `version` | Parsed; the app falls back to its own when it is missing |
| `/ui/home/campus` `sections` | The map tab's campus sheet (`CampusSheetBody`) draws them |
| `/ui/home/campus` `minAppVersion` | Parsed, not read |
| `/ui/home/transitlist` `data` | The transit tab's list of bus cards in installed builds before the transit layout, which the app sources no longer call; a tap opens `action.route` for `action.groupId`. Its shape is frozen: an unknown `action.route` opens the bus realtime screen there |
| `/ui/home/transitlist` `meta.busListCount` | Served, not read |
| `/ui/home/transit` `sections` | The transit tab draws each in order and drops a section of an unknown type; a `campus` section only while its campus is selected |
| `/ui/home/transit` item `kind`, `action` | The tab drops an item of an unknown kind and opens `action` on a tap, never a route derived from `kind` |
| `/ui/home/transit` group `initialState`, `items` | The tab draws a group as a box, folded or unfolded by `initialState` until the user toggles it (an unknown state draws folded), and its items inside |
| `/ui/home/scroll` | No caller in the app sources |

## Invariants

- Every dataset is validated at push with the server's own schema and rules from the pushing checkout, its mini app references against the `miniapps` dataset the target database stores, a home `game` tile against the stored `games` dataset unless it names one of `BUNDLED_GAME_IDS`, and parsed again at read. Unknown keys are refused in all three, so a misspelt key cannot pass and do nothing.
- A request reads the registry only when its stored data names a mini app (`homeLayoutReferences`, `campusBannerReferences`, `transitLayoutReferences`; a reference to `games` is not one), and then takes one snapshot for every check and the response. The home layout and the campus banners are filtered once per pair of dataset and registry revisions, so a push of either is served within `DATASET_CACHE_TTL_MS`. With no registry ever read, a route whose data names a mini app answers `503 MINIAPP_REGISTRY_UNAVAILABLE` without `Cache-Control`, and a route whose data names none serves.
- The home layout is parsed at read (`storedHomeLayout`). `UiHomeService` holds it for `DATASET_CACHE_TTL_MS`, keeps the last good one through a failed, missing or invalid reload for `DATASET_STALE_WINDOW_MS`, and with none answers `503 HOME_LAYOUT_UNAVAILABLE` without `Cache-Control`, remembered for one `DATASET_CACHE_TTL_MS` so a missing layout costs one read a minute. Only a missing or invalid layout and a failed read (`UiHomeLayoutReadError`) answer `503`; any other error is a fault and reaches the filter as a `500`. `ui.home_layout.missing`, `.invalid` (per revision) and `.read_failed` log at most once a minute, with `suppressed`. A left-out item is dropped, then a grid it empties, never a carousel.
- The campus banners (`storedCampusBanners`) and the transit layout (`storedTransitLayout`) keep the same read contract through `createDatasetLoader`, answering `503 CAMPUS_BANNERS_UNAVAILABLE` and `503 TRANSIT_LAYOUT_UNAVAILABLE` without `Cache-Control`, with their own `.missing`, `.invalid` and `.read_failed` lines under `ui.campus_banners` and `ui.transit_layout`. A banner whose action fails its check against the registry is left out (`toCampusBannerIssues`), then the carousel it empties.
- A transit layout push is refused for a repeated section or item id, an empty section or group, a broken link action, a group inside a group or without `initialState`, a `visibleWith` bus group that is unknown or that its own section does not place, or a bus group or served station of the checkout not placed exactly once (a station with no campus at most once), children of groups counted (`transitLayoutFile`, `toTransitLayoutIssues`). Per request, `UiTransitTabService` hands `UiTransitService` the ids the running server serves: a left-out transit item is dropped, and an unplaced group or station is logged (`ui.transit_layout.unplaced`) and served nowhere, never appended. A group meant to be hidden keeps its place and uses its visibility. The bus groups are read per request from the bus config, whose Jongro stations come from the bus registry, so a missing registry route answers `503 JONGRO_REGISTRY_UNAVAILABLE` on both transit routes too ([bus](bus-architecture.md), "Invariants").
- A transit item's id is `bus:`, `subway:` or `group:` and its referent's id, or a link's own slug (`toTransitItemId`); a transit item carries no arrival, which stays on each kind's own route.
- Per request, a group whose `visibleWith` bus group is hidden is left out, then hidden bus items inside a group, then a group left with no item, then an emptied section (`toGroupTransitItems`, `UiTransitTabService`).
- Section and banner ids share one namespace and tile ids another (`findRepeatedId`): each is an analytics item id for a tap.
- A banner shows inside its window on the injected `Clock` (`isBannerShowing`). `GET /ui/home`, `GET /ui/home/campus` and `GET /ui/home/transit` are cached for `UI_CACHE_CONTROL`, which also bounds how late a window takes effect.
- An emptied home carousel is still sent, because the app draws its default banner there; an emptied campus carousel is left out, because the campus sheet has none.
- A bus group card and a bus transit item also leave the tab once every service their group's screen lists has ended (`withoutEndedBusGroups`): the stations visible with the group go with it, and a section it leaves empty is dropped. One service still running, one between two records, a continuous one whose term has no record and one whose subject has not published keep the card, and so does an unreadable schedule content. A card whose every service is not posted for today's term keeps it too. A bus item's `mark` on `/ui/home/transit` is one line (`toBusMark`): the `mark` the layout writes under that item, a localized text served in the request language, else "시간표 공지 전" in the request language while its group is not posted, else null. The written line wins over the not-posted one, because the app draws one line and an operator who wrote one means it for now. It sits on a bus item at the top of a section and inside a group, never on a group's `visibleWith`, and nothing ends it: the operator removes it with a push. `/ui/home/transitlist` is frozen and carries no mark (`listNotPostedBusGroupIds`).
- A bus group card and a bus transit item show by their group's visibility: always, or a date range counting whole days in KST whose first day a `fromTime` (KST `HH:mm`) may open later (`isBusGroupVisible`). A malformed `fromTime` throws instead of hiding the card, and `bus-config.config.ts` refuses a malformed date or time at import.
- The served shapes are built from named fields, so a window and the untranslated text never reach the wire; the `.wire` files publish them.
- `HOME_LAYOUT_VERSION` and `TRANSIT_LAYOUT_VERSION` change only on a breaking change; a new section type, tile kind or item kind is not one.
- Only `UiModule` binds the general limiter on `/ui`; the sub-modules bind nothing.

## Open questions

- `GET /ui/home/transitlist` is frozen and logs `ui.transit_list.legacy_called` at most once an hour with the calls it held back. It is deleted once that line stays near zero for two weeks and the `/app/config` `minVersion` is at or above the first build that renders the transit layout.
- `GET /ui/home/scroll` has no caller in the app sources beyond an endpoint constant. Whether to remove it waits for request logs.
- The first four tiles of the home grid repeat the map's base chips, which builds without the `link` chip kind drop; the two are kept in step by hand ([configure-home.md](../how-to/configure-home.md#rearrange-the-grids)). Whether the tiles stay once those builds are gone is open.
- `minAppVersion`, `meta.busListCount` and `meta.itemCount` are served and not read.

## Related

- [Configure the home screen](../how-to/configure-home.md): editing the layout, the banners and the tiles
- [Edit runtime data](../how-to/edit-runtime-data.md): `npm run data`, the home layout's only writer
- [Register a mini app](../how-to/register-a-miniapp.md): the registry the tiles and the feed reference
- [ADR 0010](../decisions/0010-server-architecture.md): the module shape
