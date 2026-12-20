---
title: Logging
type: reference
status: accepted
owner: spencer0124
last-updated: 2026-12-20
audience: internal
---

# Logging

> What a log line contains, how to write one, which lines become Sentry Issues, and what is never logged.

## A line

Production writes one JSON object per line to stdout; development pretty-prints the same object. Every line has:

| Field | Meaning |
| --- | --- |
| `time` | ISO 8601, UTC |
| `level` | `debug` · `info` · `warn` · `error` · `fatal` |
| `hostname` | The compose service that wrote it (`api-1`, `poller`, …), set per service in `docker-compose.yml` |
| `service`, `role` | `skkuverse-server`, and the `ROLE` the process runs as |
| `event` | What happened, as `domain.subject.verb` — the key to search and alert on |
| `msg` | The same thing in words, for a human scanning output |
| `reqId` | Present on every line written while serving a request; absent for pollers, boot and shutdown |

`reqId` is the client's `X-Request-Id` when well-formed, else Cloudflare's `CF-Ray`, else a UUID, and is echoed in the response's `X-Request-Id`. One id therefore finds a request's access line, every line written while serving it, and its Sentry Issue (tag `request_id`). The mechanism is an AsyncLocalStorage scope plus a pino `mixin` (`src/infra/log-context.ts`, `src/infra/http-logging.ts`), so a service logs through the shared `logger` and still gets the id.

Access lines (`msg: "request completed"`, or `"request errored"` for a 5xx) add `req` (method, masked URL, IP, a few headers), `res.statusCode`, `responseTime`, `appVersion`, `platform`, and `route`: the matched route template (`/notices/:id`), absent when no route matched. Grouping 5xx by `route` keeps one endpoint one series; the raw URL would split it into a series per id. On a route that runs the authentication middleware they also add the fields the request authenticator returned ([0023](../decisions/0023-perimeter-ports.md), D1). A returned field named like a key the logger writes itself (`level`, `time`, `msg`, the base fields, `reqId`, the fields above and `err`) is dropped, so no key is written twice, and only the access line carries the rest.

## Writing a line

```ts
logger.warn({ event: "bus.hssc.fetch_failed", err }, "HSSC fetch failed");
```

- **Fields first, with an `event`.** `domain.subject.verb`, lower-case, `snake_case` words: `notices.dispatch.sent`, `health.db_unreachable`, `map.event_overlays.actions_dropped`. Reuse an event for the same happening in another place; never reuse one for something different.
- **A static message.** Values go in fields, where they can be grouped and filtered, not interpolated into the text.
- **`err` is the Error itself**, never `err.message` or `String(err)`. The serializer keeps the type, message, stack and `cause`, and drops request config (`src/infra/log-redact.ts`).

`eslint.config.js` enforces all three in `src/`, plus `no-console`. A variable holding a message string passed as `err` gets past the rule, so do not do it.

**A condition that recurs on every request** — a deprecated endpoint still being called, a database that stays down, a bad config served from cache — goes through `createLogThrottle` (`src/shared/log-throttle.util.ts`): one line per key per interval, with `suppressed` counting the ones skipped. An outage then costs one line a minute, not one per request.

**Expected outcomes are not errors.** A dead link upstream, an expired token, a TOPIS "no result" are answers: a 4xx/502 or a debug line, never the exception filter's 500. The filter's 500 is a Sentry Issue, reserved for faults in this code.

## Levels

| Level | Use for | Sentry |
| --- | --- | --- |
| `fatal` | The process is about to exit | An Issue through the crash handlers |
| `error` | A person should look: a 5xx, a failed send, a poller declared failing | Nothing — see below |
| `warn` | Degraded but serving, or recovering on its own | Nothing |
| `info` | Lifecycle and state changes: boot, shutdown, a sweep's result | Nothing |
| `debug` | Detail for development | Nothing; production does not write it |

Access lines take their level from the status: 5xx `error`, 4xx `warn`, but 401 and 404 `info`. `/health/*` is not logged at all.

**Error-level lines do not become Sentry Issues.** A poller logs once per failed tick, so an upstream outage would raise an event per tick. Issues come only from unknown errors reaching the exception filter (5xx), a poller being declared failing (once per failing spell), a dropped schedule override (below), a failed bootstrap (`src/main.ts`), and uncaught exceptions and unhandled rejections (`src/instrument.ts`).

A `bus_overrides` document that fails its schema is left out of the read, so its day serves the weekly pattern the operator closed or replaced. Because that fails open, the repository (`src/bus/schedule/bus-schedule.repository.ts`) also raises `BusScheduleDroppedOverrideError` (`src/bus/schedule/bus-schedule.error.ts`) as an Issue tagged `collection: bus_overrides`, naming each dropped document's `serviceId` and `date`, at most once an hour per document.

**Sentry is for errors, not logs.** No line goes to Sentry Logs.

## Pollers

A poller reports by resolving or rejecting; it does not log its own failures. The registry (`src/scheduling/poller-registry.service.ts`) turns outcomes into state changes, so an upstream outage costs a few lines rather than one per tick: `poller.failing` (error, and one Sentry Issue tagged `poller`) when it declares a poller failing, `poller.still_failing` (warn) every 15 minutes while it stays down, and `poller.recovered` (info) at the first success after. How many failed ticks declare a poller failing depends on its interval (`src/scheduling/poller-registry.service.ts`).

Every 5 minutes the poller process pings the URL in `HEALTHCHECKS_POLLER_PING_URL`, except while a fast poller (under a minute between ticks) is declared failing. Unset, nothing is sent. A poller ticking a minute or more apart reports only through its own Issue: withholding the ping for its whole interval would hide the fast pollers. A ping that fails, answers non-2xx or takes over 5 seconds logs `poller.healthchecks_ping_failed` (warn) with the HTTP `status` or the error's `reason` (its name only), never the URL, which is the check's credential.

Upstream answers that carry no usable data throw `UpstreamError` (`src/infra/upstream.error.ts`) with the upstream's code, so they count as failures too. A TOPIS `headerCd` of `"4"` (no result) is not a failure.

A TOPIS call that fails also puts `failure` on the error, so the line alone says what failed (`toTopisFailure` in `src/bus/bus.rules.ts`). Its `kind` is one of these:

- `outage`: an HTTP error status, or the `reason` no answer came (`ECONNREFUSED`)
- `auth`: the gateway refused the key, with its `status` and `message`
- `quota`: the key's daily quota is spent, with the `message` that says so
- `timeout`: no answer in time
- `shape`: an answer with no usable envelope, with a `detail`

The message opens with the same kind: `TOPIS outage (jongro 07 list, 503)`.

A Jongro realtime poller (`jongro-<code>`) whose route has no `jongro_routes` document rejects with a `BusRegistryBootstrappingError` (`src/bus/registry/bus-registry.error.ts`), naming the route and the identical observations counted so far, until the tick that inserts the route from TOPIS resolves. A bootstrap while buses run inserts at the third tick, before the poller is declared failing; a route that stays missing (overnight on a fresh database, or TOPIS disagreeing) is declared failing, and the insert logs `poller.recovered`.

The GBIS seat poller (`gbis-seats-<code>`, `src/bus/realtime/gbis/`) rejects with an `UpstreamError` that keeps the status, the GBIS result code or the gateway's reason code, and never the service key, a query parameter.

The arrival-estimate pollers (`shuttle-eta-live`, `shuttle-eta-baseline`, `src/bus/eta/`) reject with a `DirectionsError` (NAVER, TMAP), an `UpstreamError` (the bus-lane probe's TOPIS positions, with its `failure` as above) or a `DailyCapError`. Each carries only the upstream, a kind and what tells it apart, never the axios error, whose config holds the API keys. A tick writes what it got before rejecting, and keeps rejecting on later ticks until a call succeeds, so an outage reads as one failing spell.

The subway pollers (`subway-seoul` every 10 s, `subway-trainmap` every 15 s, `src/subway/seoul/`) reject with a `SubwaySeoulApiError`, a `SubwaySeoulTrainmapError` or a `DailyCapError`. Each carries only its source, a status and a code, never the request URL, in whose path the API key sits. Each poller fails on its own while the other keeps the arrivals current, and outside the service window a tick calls nothing and resolves. Within a tick each call settles apart: the tracker gets what answered, then the tick rejects with the first failure, so one line's broken page still leaves the other line tracked; a tick whose every call failed tracks nothing. A train-map line whose page holds no train is not a failure until it has had none for over 30 minutes, since each line is empty for a while after the window opens; then `subway-trainmap` rejects with `seoul-trainmap: line N: no train since <ISO instant>` (`unexpected_shape`).

The mini app manifest pollers (`miniapp-manifest-<hostname>`, one per first-party origin, every 4 minutes, `src/miniapps/manifest/`) reject with a plain `Error` that names only the origin and what went wrong (`manifest 503 from <origin>`, `manifest redirected from <origin>`, a size cap, an abort or a `SyntaxError`), and store nothing on that tick. At 4 minutes each is declared on its second failed tick in a row, so a single timeout or reset that the next tick recovers from stays a `poller.tick_failed` debug line; a second is `poller.failing` and one Sentry event per failing spell. Sentry groups those events by error kind, not by origin, since every manifest poller throws from the same lines; the event's `poller` tag names the origin. They write no line of their own.

Every reader of the mini app registry, the `miniapps` dataset, takes it through `MiniappsService.current` (`src/miniapps/`), with the read contract of every dataset: a failed reload after a good read logs `cache.reload_failed` and serves the last good revision.

A ui item left out because the registry revision read does not hold its mini app (`ui.home_layout.item_left_out`, `ui.campus_banners.item_left_out`, `ui.transit_layout.item_left_out`) carries `revision` and `registryRevision`, and is logged once per pair.

## Never logged

Requests and errors are logged from an allowlist (`src/infra/log-redact.ts`):

- Request headers other than those in `LOGGED_REQUEST_HEADERS` — so no `Authorization`, `Cookie` or `X-Internal-Token`.
- The value of any query parameter whose name looks like a secret (`key`, `token`, `signature`, …), in request URLs, axios error URLs, and Sentry breadcrumbs.
- On a `*.seoul.go.kr` host, the path segment before the response type (`json`, `xml`, …), where Seoul's open APIs put the key (`/api/subway/<key>/json/...`). Sentry events also get this masking on URLs quoted in their message, exception values and breadcrumb messages (`src/infra/sentry-scrub.ts`).
- An axios error's `config`, `request` and `response`, at any depth.

Sentry gets the same treatment, and its SDK is told not to collect cookies, bodies, user fields or stack-frame locals (`src/infra/sentry-options.ts`).

`__tests__/nest/infra/logging.test.ts` and `sentry.test.ts` fail if a token, cookie or service key reaches either output.

## Related

- [`src/infra/log-redact.ts`](../../src/infra/log-redact.ts) — the allowlists for headers, query values and errors
- [`src/scheduling/poller-registry.service.ts`](../../src/scheduling/poller-registry.service.ts) — the poller states and the heartbeat ping above
