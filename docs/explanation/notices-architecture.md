---
title: Notices Architecture
type: explanation
status: draft
owner: spencer0124
last-updated: 2026-12-15
audience: internal
---

# Notices Architecture

> What `src/notices/` serves: the notice tabs, lists and details the crawler's documents feed, the same lists and details cut to the next app version's fields under `/v2/notices`, a week's schedule entries grouped by building for the map tab, the overview stub the released app still calls, the attachment proxy, and the push dispatch the crawler's ping triggers. Read it before you change a notice route, a push field or the tab files.

## Context

The crawler owns the `notices` collection: it writes every document, and the summary fields skkuverse-ai stores through it are read by no route here. This server reads it, adds one read index, and writes only the five push fields of the dispatch. The tab files (`categories.json`, `sources.json`, `exclude-reasons.json`) are the crawler's codegen output, hash-locked and copied by the umbrella. The root holds the module file, the document type, the tab files' loader and what several flows share; `tabs/`, `list/`, `detail/`, `overview/` (a stub), `attachment/` and `dispatch/` are one flow each. `schedule/` parses the crawler's `schedule`, the timeline of the umbrella's notice brief decision, expands each item's occurrences and names its places through building, for `detail/`, which serves it as the timeline; `calendar/` turns those items into the iCalendar text both `schedule.ics` routes serve, and holds no read of its own, so it outlives the released detail. `blocks/` parses the crawler's `brief`, `audience` and `refs`, for `detail/`, which serves them beside the timeline. `v2/` serves the next app version: `v2/list/` and `v2/detail/` read through the services of `list/` and `detail/`, cut each notice to the fields the app reads and serve it under `/v2/notices`, `v2/detail/` serving the calendar export there too, the notice a share code names and an article number's public form, `link-previews/` reads the crawler's `link_previews` for `v2/detail/`, which serves each refs link with its page's title and site name, `v2/places/` reads every notice that stores a place id and serves a window of up to seven days' schedule entries grouped by the building their places stand in, through `NoticesScheduleService`, and `NoticesV2Module` binds that prefix to the same authentication and limiter as `/notices`. A `v2` file imports no wire, controller or mapper of the released routes, so dropping those routes touches no `v2` file. The server serves the stored summary fields, the `schedule` and the three blocks, and reads nothing else the crawler writes after a notice's first save.

| System | Quirk tag | Gives | Enters at |
| --- | --- | --- | --- |
| skkuverse-crawler | `skkuverse-crawler` | The notice documents with their `schedule`, `brief`, `audience` and `refs`, the link previews keyed by link URL, the unique article index, the tab files and the ping after a cycle that stored a new notice | `NoticeDoc`, `NoticesScheduleService`, `NoticesBlocksService`, `NoticesLinkPreviewsRepository`, `NoticesV2PlacesRepository`, `noticesConfig`, `NoticesDispatchController` |
| MongoDB Atlas | `atlas` | The list, detail and placed-notices reads and the atomic dispatch claim | `NoticesListRepository`, `NoticesDetailRepository`, `NoticesV2PlacesRepository`, `NoticesDispatchRepository` |
| SKKU department sites | `skku`, `gnuboard` | Attachment files, some behind a board session or a hotlink check | `NoticesAttachmentClient` |
| axios | `axios` | The outbound calls of the proxy | `NoticesAttachmentClient` |
| The push Cloud Function | `push-function` | The fan-out to the notice's topics and its delivery counts, and a refusal of an empty title or body | `NoticesDispatchClient`, through `postToFcmFunction` |

## Glossary

| Term | Means | Derived from | Not |
| --- | --- | --- | --- |
| notice (`NoticeDoc`) | One crawled article on one board, as stored, its push fields included | the crawler's document | `NoticeDto` |
| source (`SourceConfig`) | One board the crawler reads, with its campus and availability | `sources.json` | a board (prose only) |
| category (`CategoryConfig`) | One tab definition, fixed to a source or a picker over several | `categories.json` | — |
| tab (`NoticeTab`) | A category as `GET /notices/tabs` serves it, in one language | `toTabsResponse` | `tabConfig` |
| list row (`NoticeListRow`) | The fields of a notice a list read loads | `LIST_PROJECTION` | — |
| list item (`NoticeListItem`) | A notice as a list cell shows it: flags, no body | `toListItem` | — |
| cursor (`CursorPayload`) | The last served row's date and id, the next page's start | `encodeCursor`, `decodeCursor` | — |
| page (`NoticePage`) | The served rows of a scan, at most the limit, one per article | `toNextPage` | `FindResult` |
| next-version list item | A notice as the `v2` list cell shows it: source, article, title, list title, department, date, views and first image, and no summary, flag or stored id | `toListItemV2` | — |
| list title (`listTitle`) | The title the crawler shortened for the list row: the `text` of the stored `listTitle`, which the list read projects with its `version` and no more, and the `v2` item serves as it is when the version is `listTitle-1` and the text is a non-empty string, else null; the server derives nothing from the title | `toListTitle` | — |
| first image (`firstImage`) | A notice's first body image that is no icon: the `$regexFind` of `LIST_PROJECTION` over the stored `cleanMarkdown`, so a list read returns the match and never the body; the `v2` item serves its address as `image.url` with the notice's `sourceUrl` as `image.referer` | `FIRST_IMAGE_PATTERN` | — |
| next-version detail | One notice as the `v2` detail screen reads it: the list item's fields, the source URL, whether it was edited, the Markdown body, attachments as name and URL, the schedule, the three blocks and the share URL | `toDetailV2` | — |
| share code (`shareCode`) | Eight random characters (`A-Z`, `a-z`, `0-9`, `_`, `-`) the crawler mints for a notice when it first stores it; it never changes and no two notices share one | the crawler's `shareCode` | — |
| share URL (`shareUrl`) | A notice's page on the web: the first-party web origin, `/p/notices/` and the notice's share code. The `v2` detail serves it, and a stored notice with no share code fails the request | `toDetailV2` | — |
| public notice (`NoticePublicV2`) | What `GET /v2/notices/:sourceId/:articleNo/public` answers, `access` telling which: `full`, the next-version detail, for a notice whose `legacyShared` flag is set, else `card`, the notice's title and its page on the board and nothing else | `toPublicFull`, `toPublicCard` | — |
| detail row (`NoticeDetailRow`) | The fields of a notice the detail read loads | `DETAIL_PROJECTION` | — |
| detail (`NoticeDetail`) | One notice with its Markdown body, attachments, a null summary and its schedule | `toDetailItem` | — |
| schedule item (`ScheduleItem`) | One entry of the crawler's `schedule`: a title and status with a start, an end or both, its series (`rrule`), removed days (`exdate`) and stretches (`gaps`), extra occurrences (`rdate`), one level of parts, its places (`places`) and its evidence | `storedSchedule` | — |
| occurrence | One stretch or moment of a schedule item in Asia/Seoul wall time, from `rrule + rdate - exdate - gaps`; the detail serves the first `MAX_SCHEDULE_OCCURRENCES` and counts the rest | `toOccurrences` | — |
| timeline minute | The wall minute an item sorts on: its end, else its start (for an item with more than one occurrence, the latest end among them; a series with no `until` has no last occurrence and sorts on the end of its first occurrence or of a later `rdate`), a point's `latest` day, else its date, and the end of a day with no time | `toTimelineMinute` | — |
| block (`NoticeBlocks`) | A notice's brief, audience and refs as the detail serves them, each `null` when the notice stores none, an empty one or one its schema refuses | `describeBlocks` | — |
| brief (`NoticeBrief`) | At most three bullets in the notice's own language, the stage's evidence left out | `storedBrief` | — |
| audience (`NoticeAudience`) | The programmes and enrolment statuses the notice names and the statuses it excludes, each value once; it filters nothing, and the levels an `audience-2` block excludes are read and not served | `toAudience` | — |
| refs (`NoticeRefs`) | The links with their domain and the phone numbers and email addresses the crawler's regex stage found | `storedRefs` | — |
| link preview (`LinkPreview`) | The title and site name of a refs link's page, which the crawler fetched ahead of the request, served only when it read the page and found a title | `toLinkPreviews` | — |
| notice schedule item (`NoticeScheduleItem`) | A schedule item as the detail serves it: as stored less its evidence, its places named by building, with its occurrences, in timeline order; the detail under `/v2/notices` adds every place in `places` (`NoticeScheduleItemV2`), and the released detail serves the first as `place` alone | `toScheduleItems` | — |
| calendar export | A notice's exportable schedule items as one iCalendar text, one event per item, its rules written as stored | `toCalendar` | — |
| window | The days `from` through `to`, both included, at most `MAX_WINDOW_DAYS`, that the map asks for; today and the six days after it by default | `noticePlacesRequest`, `toDefaultWindow` | — |
| window entry (`ScheduleWindowEntry`) | A schedule item or part that touches a window: its id, title and status, every occurrence that touches the window in time order, and each of its places as served with the place sheet it opens | `NoticesScheduleService.describeWindow` | — |
| placed notice (`PlacedNotice`) | A notice that stores a place id, as the places map names it (source, article, title, department) with its parsed schedule items, kept until the read returns new rows | `NoticesV2PlacesService` | — |
| earliest copy | The copy of an article the places map shows: the one with the smallest `_id`, which every copy's `dupOf` names | `selectEarliestCopies` | — |
| places window (`NoticePlacesWindow`) | A window's entries grouped by the building their places open a sheet of, buildings by item count then name, items by their first occurrence | `toPlacesWindow` | — |
| cluster key (`clusterKeyOf`) | What the copies of one article share: the crawler's `dupOf`, or the notice's own `_id` while the crawler has not linked it; the list and the push each count an article once on it | `dupOf` | — |
| cluster member (`ClusterMember`) | A copy at or before the cursor of a list of several sources, read for its cluster key: an earlier page served its article | `CLUSTER_MEMBER_PROJECTION` | — |
| scanned row (`ScannedRow`) | A row of a list of several sources read only for its place in the list and its cluster key; the rows served are read again in full | `SCAN_PROJECTION` | — |
| shown copy | The copy of an article a list of several sources serves: the first in list order, which no crawl moves | `selectShownRows` | — |
| representative (`selectRepresentative`) | The copy a merged push links to | the group and its topics | — |
| pushed copy (`PushedCopy`) | A copy of a claimed cluster that pushed, not skipped: its id, board, cluster and push time | `NoticesDispatchRepository.listPushedCopies` | — |
| push plan (`PushPlan`) | The topics a group pushes to now, and the covered topics whose devices the push function leaves out | `toPushPlan` | — |
| claim window (`ClaimWindow`) | The age floor, lease cutoff and attempt cap of one claim | `toClaimWindow` | — |
| sweep summary (`SweepSummary`) | What one dispatch sweep claimed, sent and skipped | `NoticesDispatchService.sweepPending` | — |
| push payload (`NoticePushPayload`) | The data the Cloud Function relays to devices | `NoticesDispatchClient.sendPush` | — |
| push text (`PushText`) | A push's title and body: 📢 and the tab's name (the department board's own name for the department tab, the source's name when no one tab lists it) over the notice's original title, never model text and never empty, which the Cloud Function rejects | `toPushText` | — |

## Structure

```mermaid
flowchart LR
  crawler["skkuverse-crawler"] -->|writes| coll[("notices")]
  coll -->|NoticesListRepository| list["GET /notices/source/:sourceId and GET /notices"]
  coll -->|NoticesDetailRepository| detail["GET /notices/:sourceId/:articleNo"]
  coll -->|NoticesDetailRepository| ics["GET /notices/:sourceId/:articleNo/schedule.ics"]
  coll -->|NoticesListService| listV2["GET /v2/notices/source/:sourceId and GET /v2/notices"]
  coll -->|NoticesDetailService| detailV2["GET /v2/notices/:sourceId/:articleNo"]
  coll -->|NoticesDetailService| icsV2["GET /v2/notices/:sourceId/:articleNo/schedule.ics"]
  coll -->|NoticesDetailService| shareV2["GET /v2/notices/share/:code"]
  coll -->|NoticesDetailService| publicV2["GET /v2/notices/:sourceId/:articleNo/public"]
  coll -->|NoticesV2PlacesRepository, cached| placesV2["GET /v2/notices/places"]
  crawler -->|writes| previews[("link_previews")]
  previews -->|NoticesLinkPreviewsRepository| detailV2
  previews -->|NoticesLinkPreviewsRepository| shareV2
  previews -->|NoticesLinkPreviewsRepository| publicV2
  ics --> calendar["phone calendar"]
  icsV2 --> calendar
  stub["a fixed null overview"] --> overview["GET /notices/overview"]
  files["tab files"] -->|noticesConfig| tabs["GET /notices/tabs"]
  sites["SKKU sites"] -->|NoticesAttachmentClient| proxy["GET /notices/proxy/attachment"]
  crawler -->|ping| ping["POST /internal/notices/dispatch-pending"]
  ping -->|claim and record| coll
  ping -->|NoticesDispatchClient| fcm["push Cloud Function"]
  tabs --> tabScreen["app: NoticesTabScreen"]
  list --> row["app: NoticeRow"]
  detail --> detailScreen["app: NoticeDetailScreen"]
  listV2 --> rowV2["next app version: NoticeRow"]
  detailV2 --> detailScreenV2["next app version: NoticeDetailScreen"]
  placesV2 --> mapTab["next app version: map tab"]
  shareV2 --> sharePage["the share page, outside this repository"]
  publicV2 --> sharePage
  overview --> card["app: overview card"]
```

What the app reads, from `skkuverse-app/packages/shared/src/notices/parser.ts` and the screens in `skkuverse-app/apps/mobile/src/features/notices/`:

| Field | App use |
| --- | --- |
| `/notices/tabs` `tabs` | The tab bar, the picker's sources with their availability and excluded-reason copy, and the default selections |
| list `summary`, detail `summary` | Parsed as nullable and always `null`: a released app version draws no summary card or badge |
| list `department`, `views`, `hasAttachments` | The row's chip, view count and attachment fallback line |
| list `nextCursor`, `hasMore` | Infinite scroll |
| detail `contentMarkdown`, `attachments` | The body, else the original page through `sourceUrl`, and the attachment list through the proxy |
| detail `schedule` | The timeline: each item's title, dates, occurrences and status, its parts as an agenda, and its place with a map button |
| detail `brief`, `audience`, `refs` | The next app version's bullets, audience table and contact rows |
| detail `author`, `views` | The header line |
| `v2` list `sourceId`, `articleNo`, `title`, `department`, `date`, `views` | The row, its link to the detail and its board name; `views` is the board's own count |
| `v2` list `image` | The next app version's row image: the first body image's address and the page to send as its Referer; the row keeps its tab emoji when `null` |
| `v2` detail `contentMarkdown`, `attachments`, `sourceUrl`, `isEdited` | The body, the attachment list through the proxy, the link to the original page and the edited mark |
| `v2` detail `schedule`, `brief`, `audience`, `refs` | The timeline, the bullets, the audience table and the contact rows, as the released detail serves them |
| `v2` detail `refs.links[].preview` | The link's title and site name, or the link alone when it is `null` |
| `v2` detail `shareUrl` | The link the app shares for the notice |
| `v2` share and public answers | The share page, outside this repository: the detail of the notice a share code names, and an article number's `full` or `card` |
| `v2` places `buildings[].building` | A marker per building on the map tab, and the sheet it opens |
| `v2` places `items[]` | The building sheet's list: each entry's notice, title, status, occurrences in the week and places, opening the detail by `sourceId` and `articleNo` |
| `/notices/overview` `overview` | The answer card above a search; the card hides on the null the stub always sends |

## Invariants

- Every notice read takes an inclusion projection (`LIST_PROJECTION`, `DETAIL_PROJECTION`, `CANDIDATE_PROJECTION`), so a field the crawler adds is never served by accident, and no list read returns a body: the first image's `$regexFind` reads it inside the database and returns only its match.
- The list reads sort on date then `_id`, never `crawledAt`, which the crawler rewrites ([ADR 0007](../decisions/0007-notice-ordering-key.md)), are hinted to `FORCE_INDEX` and bounded by `HOT_READ_MAX_TIME_MS`; `NoticesListRepository` creates that index at boot.
- A list serves each article once, as its shown copy at that copy's place in the list (umbrella ADR `0001`), whether it names one source or several, so a board's own repost shows once, as its newest copy. The order, the cursor and `hasMore` follow the served rows, so a page never repeats an article an earlier page served.
- The released list routes check their input in one schema, in the order they answer: the source, then the cursor. A search text that is empty, too long or holds a control character is dropped, never an error.
- `NoticesDispatchRepository` is the only writer of `pushedAt`, `pushAttempts`, `dispatchClaimedAt`, `pushError` and `pushSkippedReason`. A claim is atomic and a lease, so two replicas never push one notice twice ([ADR 0003](../decisions/0003-fcm-dispatch-cloud-function-claim-lease.md)), and the age gate is the notice's own KST date ([ADR 0008](../decisions/0008-dispatch-age-gate-on-publication-date.md)). A notice is claimable as soon as it is stored: no later stage of the crawler gates it, `aiSummaryAt` included. Each claim takes the newest claimable notice, by `date` then `_id`, so a backlog larger than one sweep sends the newest first. A group whose boards have no push topic (a `skku-main`-only article) is recorded as a skip: `pushedAt` set, so no claim takes it again, `pushSkippedReason: "no-topic"`, and no attempt counted.
- Cross-posted copies of one article, the notices of one cluster key, share one push to the union of their topics ([ADR 0005](../decisions/0005-notice-dispatch-content-group.md)), capped at `TOPIC_CAP`. A copy claimed in a later sweep pushes only to the topics the cluster has not pushed, while the cluster's latest push is newer than `REPOST_PUSH_AFTER_DAYS`, with the reached ones sent as `excludeTopics`, and is recorded as a `"duplicate"` skip when none is left; a copy claimed `REPOST_PUSH_AFTER_DAYS` days or more after the cluster's latest push pushes in full.
- A notice's stored `schedule` reaches a flow only through `NoticesScheduleService`, which parses it with `storedSchedule`, the zod mirror of the crawler's schema (`contracts/consumed/notice-schedule.schema.json`). `__tests__/contracts/notice-schedule.test.ts` judges each fixture by both and pins where they differ on purpose: the mirror strips an unknown key, ignores the crawler's `key` and `groupId`, takes any item id unique in the notice, and refuses an id another item or part repeats, a day no calendar has, a part with parts of its own and a series whose start or end is a range of days (`latest`), which the schedule stage never writes and a series cannot repeat. A notice with none, an empty list or a value the schema refuses, one in the earlier stored shape included, has no schedule (`null` on the detail, `NOT_FOUND` on the export); a refused one logs `notices.schedule.unparsed` with the notice id, at most once a minute per notice. A place id building names gets its name and building sheet; when building's read fails, every place keeps its words and the detail still answers. Every date and time is Asia/Seoul wall time, computed on day numbers and clock strings, never a `Date` in the host's zone. A series' cost does not grow with its `until`: past the head that holds its first occurrences in time order, it expands only the days an `exdate`, an `rdate` or a gap's edge marks and the last rule day of each stretch between them, and counts the other rule days from day numbers, so `omittedCount` and the timeline minute stay exact however far its `until` lies. The places map finds an entry's occurrences in a window from the same expansion with no cap: a series is cut at `to` and expanded on each day an occurrence reaching the window starts, so a window past the head, or of a series with no `until`, costs no more than the head, and the cap never cuts a window. The calendar export leaves out an item dated by a range of days (`latest`), keys each event's `UID` on the cluster key and the item id, and writes the stored rules with no cap; the item-to-iCalendar table is in `docs/reference/notices-api.md`.
- The places map (`GET /v2/notices/places`) reads every notice that stores a place id, not soft-deleted and on or after the start-date floor, in one cached read (`NoticesV2PlacesRepository`) that a sparse index on each place-id path bounds to those notices, keeps each copy group's earliest copy, and parses each schedule and answers each window once per read. A window is at most `MAX_WINDOW_DAYS` long. A place counts only through the place sheet building names for its stored id, and an entry with none is left out; a failed building read rejects the request rather than answer an empty window.
- A notice's stored `brief`, `audience` and `refs` reach a flow only through `NoticesBlocksService`, which parses each with the zod mirror of its stage's output (`storedBrief`, `storedAudience`, `storedRefs`) and serves content only: the evidence a stage keeps (a bullet's quotes, the title's question, the audience quotes, the run record) and any field a later study adds are stripped at the parse. A block that is absent, null, empty or refused is `null` on the detail, and a refused one logs `notices.block.unparsed` with the block and the notice id, at most once a minute per notice and block. The `brief` parses only with a `brief-2` version and at most three bullets, so the brief of the earlier pipeline that old documents still carry is refused. The audience serves each value once, and the server filters no notice by it.
- Every `v2` detail carries a `shareUrl` built from `WEB_ORIGIN` (passed to `toDetailV2` through its context, since a mapper imports no `infra` file) and the stored `shareCode`; a stored notice with none fails the request instead of serving a link built from nothing.
- `GET /v2/notices/share/:code` finds a notice only by its stored `shareCode`, not soft-deleted, through the crawler's unique index on it, and answers the detail the article route answers, assembled by the same service method; a code that is not eight characters of `A-Z`, `a-z`, `0-9`, `_` and `-` is `400 INVALID_PARAMS` before any read. `GET /v2/notices/:sourceId/:articleNo/public` reads the notice's row first and assembles the detail (schedule, blocks, previews, copies) only for a `legacyShared` notice, so a `card` costs the one row read.
- The `v2` wires carry only what the next app version reads. A field the released wires keep for released app versions (the null summary, the stored ids, the edit history, the hashes) and every stored evidence field is absent from them, and each `v2` wire is its own schema in `contracts/produced/`. `docs/reference/notices-api.md` lists the files that go when the released routes do.
- A link preview reaches the `v2` detail only through `NoticesLinkPreviewsService`: one batched read of the `ok` documents for the refs' distinct link URLs, `MAX_PREVIEW_URLS` at most, each parsed on its own, nothing fetched at request time. Only a document whose status is `ok` and that has a title is served, and a failed read costs the previews and logs `notices.link_previews.unavailable`, never the detail. The released detail serves no preview.
- The cursor, the limit and the search text of the two list flows are parsed by one definition each at the root (`decodeCursor`, `listLimit`, `listCursor`, `listSearchText`), so a cursor minted by one flow is read by the other.
- The tab files are parsed at import by `noticesConfig`, and a bad file stops the boot with `notices.tabconfig.invalid`.
- An attachment request reaches only what `OUTBOUND_POLICY` allows for `notice-attachment`, on every hop ([ADR 0023](../decisions/0023-perimeter-ports.md)), and a type not known safe inline is served inside the sandbox CSP.
- The overview route reads no notice, writes nothing and calls no other service: every valid query gets a null overview with reason `unavailable`, and only a bad query fails, with `INVALID_PARAMS` or `INVALID_SOURCE_ID`, once `ACCESS_POLICY` has let the request through.
- A route that declares an access class with `@AccessRoute` asks `ACCESS_POLICY` after authentication and before any pipe, and a refusal answers `401 UNAUTHORIZED` or `403 FORBIDDEN` before the handler runs ([ADR 0023](../decisions/0023-perimeter-ports.md)); `docs/reference/notices-api.md` lists each route's class.

## Open questions

- Notice reads are typed, not parsed per read ([ADR 0010](../decisions/0010-server-architecture.md), data access): `NoticeDoc` carries the crawler's `CONTRACT` tag, and the list and detail reads are reasoned entries in `__tests__/architecture/exemptions/repository-reads.json`. The crawler's exported document type replaces the hand-written one.
- `notices.topics.ts` has no role suffix because it reads the loaded categories itself; it joins a `.rules` file once it takes them as an argument.
- A list read whose hinted index is missing answers a server error.

## Related

- [Notices API](../reference/notices-api.md): the routes field by field, and the design notes
- [ADR 0003](../decisions/0003-fcm-dispatch-cloud-function-claim-lease.md): the dispatch claim lease
- [ADR 0005](../decisions/0005-notice-dispatch-content-group.md): one push per cross-posted article
- [ADR 0007](../decisions/0007-notice-ordering-key.md): the list's sort key
- [ADR 0010](../decisions/0010-server-architecture.md): the module shape
