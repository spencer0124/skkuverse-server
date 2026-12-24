---
title: Docs Index & Conventions
type: reference
status: accepted
owner: spencer0124
last-updated: 2026-12-24
audience: internal
---

# Docs Index & Conventions

> The index of skkuverse-server's docs and the single source of truth for how to write them. Read it before you write a new doc. Why this structure: [decisions/0001](decisions/0001-adopt-diataxis-docs-structure.md).

## Which source wins (when docs disagree)

This absorbs the rules once scattered through the legacy flat docs. When two docs, or a doc and the code, disagree, trust them in this order:

1. **The code (`src/`)**: the final word on file names, constants and endpoints. A doc points here instead of copying values.
2. **`README.md`**: the current stack, layout and how to run it (it reflects the 2026-05-31 NestJS migration).
3. **`docs/` (as this index lists it)**: the Diátaxis docs. `status: accepted` is authoritative; `draft` is a draft. An ADR has no status: it holds only the decisions in force (ADR 0032).
4. **`CLAUDE.md`**: the agent guide: commands and the hard rules, pointing at code and docs instead of copying them. Area-specific agent rules live in `.claude/rules/`.

## Folder structure (Diátaxis)

Docs are split by [Diátaxis](https://diataxis.fr/). **A doc is classified by the reader's need, not by its topic.**

| Folder | Need | Contents |
| --- | --- | --- |
| `how-to/` | Get it done (a task) | Runbooks: the steps to reach one goal |
| `reference/` | Look it up (information) | Facts no code states: the logging conventions and the mini-app signing protocol. An API's shape is its `src/**/*.wire.ts` file |
| `decisions/` | Understand it (context) | ADR (`NNNN-kebab-title.md`), in Korean, in the ADR 0032 format |
| `plans/` | — | No plan files (ADR 0032): only a temporary Multi-phase plan from the pstack `poteto-mode` playbook, deleted when its work is done |

**One doc, one need.** When steps and background mix, split the doc and link the parts to each other.

## Docs index

### how-to (runbooks)

| Document | Summary |
| --- | --- |
| [verify-notices-changes.md](how-to/verify-notices-changes.md) | How to verify a `/notices/*` or `/v2/notices/*` change before merging and deploying it |
| [run-the-server-locally.md](how-to/run-the-server-locally.md) | Running `npm run dev` for a client on a simulator, an emulator or a phone — the `PUSH_DELIVERY`/`CACHE` switches a local run defaults to off, the address per device, and what still reaches production |
| [configure-home.md](how-to/configure-home.md) | What `GET /ui/home` serves — the banner carousel (images, rotation, the app default's place, time windows) and the tile grids (mini apps, games and links, mixed), and uploading a banner |
| [edit-runtime-data.md](how-to/edit-runtime-data.md) | Editing a dataset in the content database with `npm run data` — pull, edit, push, history, rollback, copying production into `_dev`, the `_dev` default and the production confirmation, and `check --prod` before a schema change or removing a referenced identity |
| [change-a-shuttle-timetable.md](how-to/change-a-shuttle-timetable.md) | Changing what a timetabled shuttle serves — a semester's timetable with `npm run schedule`, a day off as a rest day or an override, a day with its own runs, and the code a new timetabled service needs |
| [edit-bus-stops.md](how-to/edit-bus-stops.md) | Changing a shuttle stop, its photo, street view or map guide, a sequence's labels, or an HSSC station label with `npm run data -- pull/push bus-stops` and no deploy — what a push checks, what stays in code, `_dev` then production, roll back |
| [update-subway-timetables.md](how-to/update-subway-timetables.md) | Changing the subway timetables with no deploy — pull `subway-timetables`, rerun `convert.py` into the pulled directory, read the push report (tables unchanged, changed with their trains added and removed, added, removed), push to `_dev` then production, roll back |
| [register-a-miniapp.md](how-to/register-a-miniapp.md) | Adding, editing or removing a mini app with `npm run data -- pull/push miniapps` — the index entry and detail, logos, a first-party origin in `origins.ts` before its push, the wait before a layout names it, and the order of a removal |
| [configure-map-overlays.md](how-to/configure-map-overlays.md) | Everything the map can draw and how to add or change one — which tier you edit, whether it needs a deploy, and what to check when a shape does not appear |
| [resync-the-jongro-registry.md](how-to/resync-the-jongro-registry.md) | When the Jongro station registry holds a TOPIS stop list change, or a route's document is missing — reading the held change from its log, checking it against TOPIS, and applying it with a guarded write on `jongro_routes` |
| [raise-the-minimum-app-version.md](how-to/raise-the-minimum-app-version.md) | Raising `minVersion` or `minOsVersion` on `/app/config` — the store release live for everyone, `npm run app-gate:check`, counting the gated devices, the `npm run data` push, the two 60-second caches, rollback, and creating the dataset from the live response (never the test fixture) |

Production configuration and data are kept outside this repository.

### reference

| Document | Summary |
| --- | --- |
| [miniapps-api.md](reference/miniapps-api.md) | How a mini app's backend signs a push send and a history read: the headers, the string to sign, the refusals and a known-answer vector the server's tests read |
| [logging.md](reference/logging.md) | What a log line contains (`event`, `reqId` = client id or CF-Ray), how to write one (lint-enforced), which lines become Sentry Issues, and what is never logged |
| [cicd-and-branch-protection.md](cicd-and-branch-protection.md) | This repository's GitHub workflows, what CI checks, where deploys run instead (outside this repository), and the rules that protect `main` |

### decisions (ADR)

ADRs live in `decisions/` and follow ADR 0032 ([0032-decision-record-format.md](decisions/0032-decision-record-format.md)).

## Writing rules

### 1. Frontmatter (required)

Every doc except an ADR starts with YAML frontmatter. An ADR has no frontmatter and no `last-updated` (ADR 0032): list a new ADR under `frontmatterExempt` in `.conventions.json`.

```yaml
---
title: <Title Case title>
type: how-to | reference | tutorial | plan | postmortem
status: draft | accepted | superseded | deprecated
owner: spencer0124
last-updated: 2026-12-20
audience: internal | public
---
```

- With `status: superseded` or `deprecated`, link the current source of truth at the top of the body.
- Update `last-updated` whenever you change a doc's substance.

### 2. Skeleton

After the frontmatter, always: one `# H1` per doc, then a `> one-line summary`. Then `##` sections, never skipping a level. Start a new doc from a copy of [`_template.md`](_template.md). An ADR follows ADR 0032 instead: start it from [`decisions/_template.md`](decisions/_template.md), not from the `adr` skeleton in `_template.md`.

### 3. Point at the source, never copy a value

**Never hard-code a file path, a version, a count or a test count in a doc.** A doc that silently starts lying when the code changes was the root cause of this repository's drift (the Express layout frozen into the docs).

- ❌ `the notices logic is in features/notices/notices.routes.js`
- ✅ `the notices routes: src/notices/v2/list/notices-v2-list.controller.ts (source of truth)`
- When you need an example value, say "as of writing" or use a `<placeholder>`.

### 4. File names

- **kebab-case, lowercase, `.md`**
- ADR: `NNNN-kebab-title.md` (a zero-padded sequence number)
- Postmortem: `YYYY-MM-topic.md`
- ALL-CAPS only for GitHub's special files (`README`, `LICENSE`)

### 5. Formatting

- Every code fence **takes a language tag** (`bash`, `ts`, `js`, `json`, `jsonc`, `yaml`, `text`)
- Structured facts (parameters, paths, options) go in a table
- Notes and warnings use GitHub admonitions: `> [!NOTE]`, `> [!WARNING]`
- **Write the body in English**, except an ADR, which is Korean (ADR 0032). This is a rule shared across the maintainers' repositories. The other exception is product copy shown to users (`label.ko`, i18n strings), which is data, not documentation; this repository declares those paths in `.conventions.json`.
  - This line once said "write the body in Korean". A Korean doc outside `decisions/` that remains has not been migrated yet: translate the part you touch.
- Lint: `npm run lint:md` (markdownlint-cli2). **The rules are `.markdownlint.jsonc`**, vendored from the maintainers' umbrella repository as the `conventions.markdownlint` contract and hash-locked. Do not edit it here: the maintainers change it at its source and run `sync_contracts.py pull`. Only which paths are checked (globs and ignores) stays local, in the root `.markdownlint-cli2.jsonc`.

### 6. Lifecycle

- Delete a doc whose content has moved or no longer holds, and fix the links to it in the same commit. Git history keeps it: no stub, no archive folder.
- A decision gets one ADR in `decisions/`, in the ADR 0032 format. A changed decision is edited in place, and a dropped one is deleted.
- When you find a doc that disagrees with the code, fix it on the spot, or at least leave a `> [!WARNING]` stale banner.
