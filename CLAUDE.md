# CLAUDE.md

NestJS 12 + TypeScript (strict) API behind the skkuverse app for SKKU: shuttle and city-bus tracking, campus shuttle timetables, notices with FCM push, building search, the campus and festival map, server-driven UI and mini apps. When sources disagree, trust code in `src/` first, then `README.md`, then `docs/` ([docs/README.md](docs/README.md) is the index and the doc-writing rules), then this file.

## Commands

- `npm run dev` — render `.env` (`npm run env:pull`, as `predev`), build, then watch with dev DB + dev APIs. `npm run dev:prod-api`: the same with prod APIs. Without access to the secret store, write `.env` yourself with the names in `config/env.dev.keys` and start with `npm run dev --ignore-scripts`, which skips the render.
- `npm test` — Jest with coverage; the thresholds in `jest.config.js` fail the run. The script adds Node's `--experimental-vm-modules`, without which Jest cannot load the ESM-only NestJS packages and `__tests__/helpers/esm-flag-guard.ts` fails every file. One file: `npm test -- __tests__/nest/bus/schedule.routes.test.ts --coverage=false`; coverage is off because the thresholds are global, so one file's run never meets them.
- `npm run typecheck` — `tsc` over `src/` and the tests. Jest does not type-check (ts-jest `diagnostics: false`), so run it after every TS change.
- `npm run lint` — ESLint, then markdownlint over `docs/**`.
- `npm run knip` — unused files, dependencies and binaries.
- `npm run check:ci` — every check CI runs, in CI's order (`scripts/check-ci.sh`): the mongod binary, typecheck, build, contract and conventions checks, the full Jest run with coverage, lint and knip. CI runs it after `sfw npm ci`. A local hook runs `npm run check:ci -- --skip test` before a push: `--skip <step>` (repeatable) leaves a step out and says so, an unknown step fails, and CI never passes it.
- `npm run build` — `tsc` into `dist/`, then `scripts/copy-build-assets.js`. A JSON file that `src/` reads with `fs.readFileSync` must be listed there, or production dies at boot.
- `npm run env:pull` — maintainers only: render `.env` from the secret store with the names in `config/env.dev.keys`, from the project and config this checkout was set up with in the secret store's CLI (`scripts/env-pull.sh`); the repository names neither. It stops when the CLI is missing, logged out or not set up for the checkout, and refuses to overwrite a rendered `.env` that was edited by hand: move the change into the secret store, then run `npm run env:pull -- --force`.
- `npm run verify:serve` / `npm run verify:serve:down` — the production topology on your machine (poller + every api replica, `NODE_ENV=production`), with every DB name overridden to `_dev`, `PUSH_DELIVERY=suppressed`, `DISPATCH_SWEEP_ENABLED=false` and `SENTRY_DSN=disabled` (`docker-compose.local-verify.yml`). It needs the production perimeter configuration and refuses to start without it (`scripts/verify-serve.js`). Never run plain `docker compose up` locally: production mode adds no `_dev` suffix, so it writes to the databases named in `.env`.
- Data scripts (`npm run schedule`, `eventmap`, `eventmap:import`, `campus:shapes`) write to MongoDB and choose prod vs `_dev` differently. Read the script header before running one.
- `npm run data -- <pull|push|history|rollback|copy-prod-to-dev|check> [<dataset>]` — edit runtime datasets in the content database (ADR 0013). Builds first, targets `_dev` unless `--prod`, and confirms a production write. `docs/how-to/edit-runtime-data.md`.

## Layout

Read the tree with `ls`. ESLint and the architecture tests check where code goes. No check states these two rules:

- `src/instrument.ts` stays the first import in `src/main.ts`: the Sentry SDK instruments `http` and Express only as they load.
- `scripts/` is CommonJS that `node` runs as written, outside `tsconfig`. Write a script in JavaScript: nothing compiles a `.ts` file there.

## Runtime topology

One image, three boot paths picked by `ROLE` (`src/main.ts`): `poller` polls external APIs into the `bus_cache` collection and binds no port; `api` serves HTTP and starts no pollers, so replicas scale horizontally; `combined` (the default, used locally) does both. What each role may do (pollers write, api reads MongoDB only and writes nothing at boot, role-scoped required values, switches gate writers, freshness by TTL) is ADR 0012 (`docs/decisions/0012-runtime-roles.md`). `/health/ready` is 503 unless the DB pings and, outside `ROLE=api`, the pollers are running. An api replica in `docker-compose.yml` must also appear in `docker-compose.local-verify.yml`: `__tests__/nest/infra/replica-topology.test.ts` fails until the two agree.

## Rules

- **Architecture: ADR 0010** (`docs/decisions/0010-server-architecture.md`). The architecture tests (`__tests__/architecture/`) and the ESLint import rules are the source of truth for where code goes; `.claude/rules/architecture.md` holds the placement rules no test can check. Every rule is strict over all of `src/`: no allowlist holds a file there; a file a rule cannot fit takes a reasoned entry in `__tests__/architecture/exemptions/` that cites a decision. New code follows `src/building/`. One role file per folder: a second repository, mapper or controller means a sub-module.
- **Tests: ADR 0011** (`docs/decisions/0011-test-strategy.md`). The conventions to follow are in `.claude/rules/tests.md`, which loads when you touch `__tests__/` or a `src/**/*.spec.ts`; the architecture tests (`__tests__/architecture/`) enforce them.
- **Branches.** `dev` is the working trunk, and the only PR into `main` is `dev` → `main`, except a Dependabot security PR, which GitHub opens against `main`: merge it by hand as soon as `ci / gate` passes, with no wait, close it if it is a major bump, then merge `main` back into `dev` at once (`docs/cicd-and-branch-protection.md`). Behavior changes are written test-first (ADR 0011, D9).
- **Responses.** A controller returns its payload and the global `ResponseInterceptor` (`src/http/response.interceptor.ts`) wraps it as `{ meta: { lang }, data }`, leaving `lang` out when the `Cache-Control` is `public` or `s-maxage` (a shared cache keys without `Accept-Language`). Extra `meta`: return `withMeta(data, meta)`. A `Cache-Control` header: `@CacheControl(...)` (`src/http/cache-control.decorator.ts`). Request input: `ZodValidationPipe` (`src/http/zod-validation.pipe.ts`). ETag/304: `EtagInterceptor` (`src/http/etag.interceptor.ts`). Only the attachment stream and `/health` take `@Res()`. Errors: `throw new AppError(code, message, status)`, rendered as `{ error: { code, message } }` by `HttpExceptionFilter`. Only `/health` writes raw JSON.
- **App-wide middleware goes in `bootstrapHttpApp`** (`src/http/http-app.bootstrap.ts`, called by `src/main.ts`) as raw Express middleware, which runs ahead of every module's `forRoutes` middleware (its WHY). Route tests build their app with `buildTestApp`, so they get it from there.
- **Naming** follows `.claude/rules/naming.md`, which loads when you edit `src/`: how to pick a name, name shapes and words to avoid. Each feature module's glossary is in `docs/explanation/<module>-architecture.md`, loaded by `.claude/rules/<module>.md`. File and class names, method verbs against return types, brand casts and minters, section-divider comments and top-level folders are tests in `__tests__/architecture/`.
- **Comments: default to none** (ADR 0027, pstack's no-comments rule). A name, a constant, an `is…` predicate, a function or a type carries the meaning. Only these comments stay, and none carries a tag: (1) a license header; (2) non-obvious behavior forced by an external dependency, platform, vendor or protocol this repository cannot reshape; (3) `prettier-ignore`, or a lint suppression whose rule is faulty, pedantic or style-only; (4) a doc comment that defines a public API contract; (5) an issue, RFC or ADR link that explains a constraint code cannot express. For any other comment, move the information to where a failure would show it, else delete it; ADR 0027 D2 maps each kind of comment to its place. A kept comment in `src/` is at most three lines and, in a shared layer, names no feature. Comments in specs follow `.claude/rules/tests.md`.
- **Logging** is lint-enforced in `src/`: `logger.<level>({ event: "domain.subject.verb", ...fields, err }, "static message")`, no `console`. Log headers, query values and errors only through the allowlists in `src/infra/log-redact.ts`; never log a raw request, headers object or axios config. Conventions: `docs/reference/logging.md`.
- **Pollers report by resolving or rejecting.** A poller fn must not catch and log its own failure: `src/scheduling/poller-registry.service.ts` turns outcomes into `poller.failing` / `poller.still_failing` / `poller.recovered`, and withholds the heartbeat ping (`HEALTHCHECKS_POLLER_PING_URL`) while a fast poller is declared failing.
- **Runtime data lives in MongoDB** (ADR 0013, `docs/decisions/0013-runtime-data-in-mongodb.md`). Data moved out of the repository is a dataset in the content database, edited only with `npm run data`, never by hand or by a committed file. Run `npm run data -- check --prod` from the new checkout before merging a change that tightens a dataset's schema or removes an identity a dataset references.
- **Config fails fast, never silently.** A required value has no default. The list is `src/infra/required-env.ts`: a missing value exits at boot (`src/infra/config.ts`) and throws in Nest (`src/config/config.module.ts`). Read config from `src/infra/config.ts`.
- **Hot reads go through `createCachedLoader`** (`src/infra/cached-loader.ts`: single-flight TTL, optional stale window), and hot queries pass `maxTimeMS: HOT_READ_MAX_TIME_MS` (`src/infra/db.ts`). Never load-test against a shared database.
- **The event map is timezone-free on purpose.** Opening windows are absolute instants (`src/map/map.document.ts`); do not add KST conversion. Bus and notices date logic uses `moment-timezone` with `Asia/Seoul`.
- **Vendored contract files are hash-locked** (`.contracts.lock.json`: `src/notices/{sources,categories,exclude-reasons}.json`, `scripts/render_env.py`, `.markdownlint.jsonc`, `docs/_template.md`, `contracts/consumed/notice-schedule.schema.json`, `.github/contract-tools/`). Do not hand-edit them. Change the producer repo, then run `python3 exported/sync_contracts.py pull --repo server` in the umbrella repo `skkuverse`. CI checks the hashes.
- **Lint must finish with 0 errors and 0 warnings.** CI (`.github/workflows/ci.yml`, pull requests to `dev`/`main` and pushes to `dev`) calls `.github/workflows/checks.yml`, which installs with `sfw npm ci`, checks registry signatures, runs `npm run check:ci`, lints the workflows with actionlint and zizmor, and reviews new dependencies; the ruleset requires its `ci / gate`.
- **Dependencies are pinned to exact versions** (no `^`/`~`; `.npmrc` sets `save-exact`). Bump one package per change and rerun `npm run check:ci`. Routine updates take only versions at least 5 days old (`min-release-age=5` in `.npmrc`). Each month, bump what an open alert names that Dependabot cannot fix, to a version at least 5 days old. Node 26 LTS only (`.nvmrc`, `engines`, `engine-strict`, `devEngines`, both Dockerfile stages): 22 reaches end of life on 2027-04-30, and 24 a year before 26. `devEngines` makes `npm run` refuse any other Node.
- **This repository is public: it says nothing about how production runs or is guarded.** No hosting provider, host or reverse-proxy detail, monitoring or alerting setup, secret-store or config name, quota, capacity or cost figure, link to a private repository or name of one this code shares no contract with, incident or vulnerability history, or statement of what a route lacks, such as a missing limit or check. Keep the names code reads (env vars, log events), state the current rule, and write "outside this repository" for the rest. This holds for code, comments, tests, docs and commit messages.
- **English everywhere** (code, comments, docs, commits). Korean is allowed only in user-facing product copy, whose files `.conventions.json` lists under `productCopy`, and in the ADRs in `docs/decisions/`, which follow ADR 0032 and start from `docs/decisions/_template.md`.

## Working here

- **The main session orchestrates.** It plans, writes the subagent briefs, reviews what each subagent returns and reports to the user. Subagents do the hands-on work: reading across many files, edits, test runs, investigations and browser work.
- **A subagent sees only its brief.** The brief carries the goal, the files to read and the constraints the work must meet.
- **Code work runs under the pstack `poteto-mode` skill** (`/pstack:poteto-mode`). Enter it before you plan a code change.

## Reviews

Reviewing a PR or a diff, here or through `@claude` (`.github/workflows/claude.yml`):

- Number findings `F1`, `F2`, …, never `#1`: GitHub links `#N` to an issue or PR.
- Mark a claim about code you did not read as **Unverified**.
- Before proposing a fix, check it against the ESLint boundary blocks (`eslint.config.js`) and the architecture tests (`__tests__/architecture/`); a fix one of them rejects is not a fix.

## Environment

| Mode | `NODE_ENV` | `USE_PROD_API` | DB names | HSSC API (`API_HSSC_NEW_*`) |
| --- | --- | --- | --- | --- |
| Development | `development` | unset | `<name>_dev` | `_DEV`, falls back to `_PROD` |
| Staging check | `development` | `true` | `<name>_dev` | `_PROD` |
| Production | `production` | forced `true` | `<name>` | `_PROD` |

Logic: `dbNameFor()` and `apiUrl()` in `src/infra/required-env.ts`. Tests run under `NODE_ENV=test`: DB names get `_test`, and missing config does not exit. `NODE_ENV`, `USE_PROD_API`, `ROLE`, `PORT`, `PERIMETER_MODE` and `HOST` are set per execution context, never in `.env`: `npm run dev` runs `PERIMETER_MODE=local-dev` on `HOST=127.0.0.1`, the containers `overlay` on `0.0.0.0`, Jest `test` (ADR 0023).

**Runtime switches** (`src/infra/runtime-switches.ts`), also per execution context: development defaults `PUSH_DELIVERY=suppressed` (no Cloud Function call), `CACHE=off` (in-process caches pass through, every `Cache-Control` becomes `no-store`), `SHUTTLE_ETA=off` (no NAVER Directions or TMAP call for shuttle arrival estimates), `SUBWAY=off` (no Seoul subway API or Seoul Metro train-map call), `REGIONAL_BUS=off` (no TOPIS call for the regional routes, 7800) and `GBIS=off` (no GBIS call for 7800's seats); production and test keep all six on. `PUSH_DELIVERY=live` in development, and `CACHE=off` in production, refuse to boot. `PERIMETER_MODE` chooses the limiter (ADR 0023). The boot line logs the resolved values. Running the server for a client on a simulator, an emulator or a phone: `docs/how-to/run-the-server-locally.md`.

**Env values live outside this repository.** `config/env.prd.keys` and `config/env.dev.keys` list exactly the names production and development read; `.env` is rendered from them with `scripts/render_env.py`, and the values are never committed. Local development renders `.env` from the secret store before every start: `npm run dev` and `npm run dev:prod-api` run `npm run env:pull` first, and a hand edit of the rendered file stops the start. Never print a secret value.

**Adding a required variable** touches `src/infra/required-env.ts`, where it takes the scope of the code that reads it (`poller`, `api`, or `all` when both do; ADR 0012, D4), and the value in `src/infra/config.ts` (a `poller` or `api` value is a `roleScoped` getter), both `config/env.*.keys` files and the dummy values in `jest.setup.ts`; a maintainer sets the value. `__tests__/nest/config/env-manifest.test.ts` checks the code and key lists against each other. Removing one takes two releases, because a deploy that fails health restarts the previous image against the new environment: the first release removes the code and the required entry but keeps the name in both `config/env.*.keys` (`KEPT_FOR_ROLLBACK` in the env-manifest test), and the second, once the first is healthy, removes the name from both lists.

## Ecosystem

Sibling repositories:

- `skkuverse-app` — React Native client; calls this API with a Firebase `Bearer <idToken>`.
- `skkuverse-crawler` — owns writes to the `notices` collection (this server only reads it) and calls `POST /internal/notices/dispatch-pending` after a crawl cycle that stored a new notice, to trigger FCM dispatch.
- `skkuverse-ai` — summarizes notices for the crawler; this server does not call it.
- `skkuverse-web` (`apps/webview`), `skkuverse-mini` (mini apps) — web clients whose origins live in `src/infra/origins.ts`.
- `skkuverse` — umbrella repo: cross-repo contracts and shared conventions.
- `skkuverse-codepush` — OTA update server; independent of this one.

Push: this server never talks to FCM directly. It calls a deployed Cloud Function (`FCM_FUNCTION_URL`), which reads device tokens from Firestore.
