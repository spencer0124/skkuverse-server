---
title: Notice v2 Reads — One Row per Article, Hand-Expanded Schedules and One Read for the Places Window
type: adr
status: accepted
owner: spencer0124
last-updated: 2026-12-20
audience: public
---

# 0031. Notice v2 Reads — One Row per Article, Hand-Expanded Schedules and One Read for the Places Window

> How the `/v2/notices` lists serve each article once without reading a whole board, why a notice's schedule and its calendar file are written by hand instead of with a library, and why `GET /v2/notices/places` answers every window from one cached read. Read it before you change a list read, the schedule expansion, the calendar export or the places read. How the module works is [notices architecture](../explanation/notices-architecture.md); the cursor is [ADR 0007](0007-notice-ordering-key.md).

## Status

Accepted, backfilled 2026-12-20. The decisions shipped before this record. Their reasons moved here from the notices reference when `docs/reference/` was deleted.

## Context

- The crawler writes every notice and links the copies of one article with `dupOf` (umbrella ADR 0001). An article posted on several boards, or posted again on one, is several notices.
- The crawler stores a notice's schedule as items with a start, an end or both, a repeat (`rrule`: only `daily` or `weekly` with `byDay` and a day `until`, with no interval, count or time zone), removed days (`exdate`), gaps, extra dates and parts (`contracts/consumed/notice-schedule.schema.json`).
- The dates that bound a schedule entry sit on its start, its end, a `latest` day, `until`, its extra dates and its parts, and a series with no `until` has no last day.

## Decision

### D1. A list serves one row per article by scanning past the page

A list read scans `CLUSTER_SCAN_FACTOR × (limit + 1)` rows after the cursor, reading only the fields that place a row and name its article (`SCAN_PROJECTION`), and keeps a row only when no copy of its article sorts before it. Copies earlier in the batch are in hand; for the rest it looks up the scanned articles' copies at or before the cursor, which an earlier page served. It scans again until it holds `limit + 1` rows or the list ends, at most `MAX_SCANS_PER_PAGE` times. A page that runs out of scans is served short with `hasMore` true, and the next page resumes after its last scanned row. The served rows are then read in full by `_id`.

The row served is the first copy in list order, and the crawler never moves either sort key, so a refresh of `crawledAt` or `views` between two pages changes no row, and an article never appears on two pages.

Rejected: a `$group` of the whole scope by `dupOf`, which reads every notice of the scope before it can serve page 1.

The poller creates the read indexes at boot (`sourceId_1_date_-1__id_-1` and `dupOf_1_sourceId_1__id_1`), and every list read and scan is hinted to them. The crawler owns only its unique `articleNo_1_sourceId_1`.

### D2. A schedule's occurrences are expanded by hand

`src/notices/schedule/notices-schedule.rules.ts` repeats a stored rule, which holds only what the context lists.

Rejected:

- **rrule.js.** Its README says it leaves out a `DTSTART` that its rule does not fall on, against RFC 5545.
- **An iCalendar library.** `exdate` on a plain span, `gaps` and `24:00` have no iCalendar meaning, so they would stay custom either way.

### D3. The calendar export is written by hand and returned as a file

`GET /v2/notices/:sourceId/:articleNo/schedule.ics` returns a `StreamableFile`, which `ResponseInterceptor` passes through, so no handler takes `@Res()`. Its iCalendar text is written from the items the detail serves (`src/notices/calendar/notices-calendar.rules.ts`, content lines by `src/shared/icalendar.util.ts`): the subset is small and no library is a dependency. An item whose start or end is a range of days is left out, since any one day of the range would be invented.

### D4. The places window is computed from one cached read

No index answers which notices touch a window, for the reasons in the context. So `GET /v2/notices/places` reads every notice that stores a place id once per cache period, keeps each schedule parsed and each window it answered until the next read, and computes a window in memory. The read examines only those notices: the poller keeps a sparse index on each place-id path, and the planner serves the filter's `$or` from the two with no hint, so a missing index costs a collection scan, never an error.

Rejected:

- **One partial index on both paths.** The planner used it only under a hint (tried on MongoDB 8.0), so the read would fail without that index and a new index would have to wait a release.
- **A bound on the posting date.** It would drop a long series posted long before the window.

### D5. The detail serves one body, and every read names its fields

The detail serves only the crawler's cleaned markdown as `contentMarkdown`, `null` when there is none, so the app falls back to the board's page. Conversion quality is the crawler's. Every list and detail read names each field it reads in an inclusion projection, so a field the crawler adds later is never served by accident.

## Consequences

- A long run of copies can make a page shorter than `limit`; only `hasMore` says the list ended.
- A new repeat form in the crawler's schedule schema needs new expansion code here and a new rule in the calendar export.
- The places window holds every placed notice in memory per replica, and a new placed notice reaches it within one cache period.
