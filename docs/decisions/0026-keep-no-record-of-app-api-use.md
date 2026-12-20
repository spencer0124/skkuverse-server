---
title: The Server Keeps No Record of the App's Use of Its API
type: adr
status: accepted
owner: spencer0124
last-updated: 2026-12-20
audience: public
---

# 0026. The Server Keeps No Record of the App's Use of Its API

> Why this repository no longer says which fields the app reads, which screen shows them, which app file parses them or what a coming app version will do, where a value the app must match is written instead, and what to check before a served field is removed or changed. Read it before you write a module doc, a `CONTRACT(...)` comment or a how-to that mentions the app.

## Status

Accepted 2026-12-20 (owner).

## Context

Two of this repository's conventions record the app's side of the API:

- Each module doc keeps a `Field | App use` table ([ADR 0010, D14](0010-server-architecture.md)): for each served field, the app screen that renders it, or "Not read yet" and what a coming app version or OTA will do with it.
- A comment in `src/` that a value must match the app opens with `CONTRACT(skkuverse-app):` and cites an app file ([ADR 0010, D10](0010-server-architecture.md)).

Both describe state that skkuverse-app owns and changes with each version and OTA, and nothing in this repository checks either against the app. On 2026-12-20, 12 of the 19 app files that comments in `src/` cited no longer existed in the app. The docs said "Not read yet" or "the app OTA will" about versions that had shipped. A reader who trusts such a line removes a field a build still reads, or keeps one nothing reads.

What the server serves is already written and checked here: each `.wire` schema is exported to `contracts/produced/` with fixtures ([ADR 0010, D13](0010-server-architecture.md)). Which installed build reads which field is a question about the app's builds, and the app can answer it from its own history.

## Decision

### D1. No record of the app's use of the API

No doc, comment, test or exemption in this repository says which fields the app reads, which screen shows them, which app file parses them, or what a coming app version or OTA will do. That state belongs to skkuverse-app, which will publish the use of each of its versions.

What the server promises stays: a field that is deprecated and still served, a value that is fixed, a key that is never removed. Such a sentence keeps the promise and drops the clause about the app.

### D2. A value the app must match is written in the wire schema

A value the app must match, such as a closed set of names or the form of an id, is written in the `.wire` schema as an enum or a regex, so `contracts/produced/` carries it to every client. A comment that points at the app for such a constraint is replaced by that encoding, or deleted when the constraint is not real. A constraint goes into a type, a test or a lint, not a comment.

### D3. Before a served field is removed or changed, check the app's tagged builds

Before you remove or change a served field, read the app builds that read it at skkuverse-app's `ota/prod/*` tags, and at its release tags once it has them. Read the tags, not a branch: recent production OTAs were tagged off `main`, so no branch holds every build that is installed.

### D4. Module docs drop the app-use table, and `CONTRACT(skkuverse-app)` is not written

- Module docs no longer keep the `Field | App use` table. This amends [ADR 0010, D14](0010-server-architecture.md): a module doc has two fixed tables, the context table and the glossary.
- `CONTRACT(skkuverse-app)` is no longer written. This amends [ADR 0010, D10](0010-server-architecture.md). `CONTRACT(<repo>)` stays for a repository that writes or reads data this server also reads or writes.
- The `module-docs` test stops requiring the table now and still allows it, until the last module doc drops it. A later check, `app-use-records`, then bans the table, `CONTRACT(skkuverse-app)` and app file paths.

### D5. The local-server how-to keeps only the server's side

The how-to for running the server against a local client keeps only the server's side and is renamed `run-the-server-locally.md`: the runtime switches, CORS, the address each device reaches, what still reaches production, and the server's own failures. How to point the app's dev build at it is the app repository's to document.

Rejected:

- **Keeping the tables and regenerating them from the app.** The app owns which fields each of its versions reads. A copy here, generated or not, is a second record that the app does not keep in step.
- **Keeping `CONTRACT(skkuverse-app)` without a path.** It is still a constraint written as a comment. Encode it, or delete it.
- **Deleting the whole how-to.** It holds server facts found nowhere else: what a local run still sends to production, the rows for `LOCAL_DEV_ONLY` and a boot failure, and the reason for the runtime switches that `src/infra/runtime-switches.ts` points at.
- **A hand-kept file of the values the server and the app share.** It is one more list that goes stale. The wire schema is that file, and it is checked.

## Consequences

- The module docs of every module but bus and ui drop the table now. Bus and ui drop it in a later change, since other work in flight holds those docs. `app-use-records` lands after that.
- The `CONTRACT(skkuverse-app)` comments left in `src/` are encoded in their wire schemas or deleted under D2, in their own change.
- Docs outside `docs/decisions/` and `docs/archive/` say only what the server serves. An accepted ADR keeps its record as written, and an archived doc stays a snapshot.
- A reviewer of a change that removes or changes a served field asks for the D3 check, since no doc here answers which build reads the field.
- The local-server how-to is `docs/how-to/run-the-server-locally.md`, and every link to it moves with it.
