---
name: verify-server
description: Check that a change to this server broke no other response, with `npm run verify`. Use after changing anything under src/, package.json or a tsconfig, before you commit a refactor or call a change done, and before a release.
---

# Verify a server change

`npm run verify` builds the code your change started from and the code in this checkout (uncommitted changes
included), starts each on the same copy of the data with its clock stopped at the same instants, sends every GET
request in ko, en and zh, and compares status, headers and body.

## Run it

```bash
npm run verify                                  # against the merge base with origin/dev
npm run verify -- --base <commit or tag>        # before a release: against what is deployed
```

It needs macOS. One run goes at a time on a machine: a second one says whose run it waits for. A run takes a
minute or more, and longer when it waits, so give it a long timeout or run it in the background. You may stop it at any
point; the next run clears up what it left. It takes no port from a running `npm run dev` and writes no `dist/`.

The data is a local copy shared by every checkout. A run makes a new one when the copy is over a day old and
`MONGO_URL` holds a connection string that can read the database (a read-only login is enough). Without one it
uses the old copy and says so. `npm run verify:data` copies anew. With no copy and no `MONGO_URL` there is
nothing to compare.

## Read the answer

| First word | Exit | What it means | What you do |
| --- | --- | --- | --- |
| `SAME` | 0 | every response it compared is what it was, on the copied data | test what is listed below it |
| `DIFFERENT` | 1, or 0 once accepted | some are not; each route lists its changed fields with before, after and moments | judge each one, below |
| `INVALID` | 2 | nothing is concluded: a database read failed, a request errs before and after, or a server did not start | read the reasons. Never treat it as a pass |

For each change under `DIFFERENT`, decide whether you meant it.

- A refactor means none: any difference is your bug.
- A change you did not mean: fix the code and run again. Look at the moments it names: `monday` is Monday 00:30 in
  Korea (still Sunday in UTC), `holiday` a weekday public holiday, `no-shuttle` a day a shuttle does not run.
- Every change intended: run the printed `--accept <digest> --reason "<why>"` command, and put the reason in the
  commit message. The digest passes those exact differences only. Never accept a list you have not read; a change
  marked `NEW` is one an earlier run did not print.

## What `SAME` proves

The requests of the list answer as before on the copied data, at those instants. Nothing else.

- `These changed lines of src/ are in functions that never ran`, under `SAME` or `DIFFERENT`: only a test can check
  them. Pollers and write paths show up here. A line you removed is listed as the line after it, when that one did not
  run. Types, comments and imports are never listed. If the note says which lines ran is unknown, treat every changed
  line as not run.
- Only whole functions are told apart. A branch no request took, inside a function that ran, is not listed.
- A line that ran can still hide a change, when the copied data holds nothing that shows it. A sort that stops reading
  numbers by value answers alike until two names it would swap are in one list. A rule about order, limits or missing
  values needs a test.

## What it does not cover

- Writes, pollers, push and calls to outside services. Tests cover those.
- What was already wrong before your change.
- Routes named in `scripts/verify/requests.js` under `LEFT_OUT`, each with its reason.
- Signed-in behaviour, rate limits and anything only the production perimeter does.
- Live bus and subway data except at the `copy` moment: at the others it has expired.

A new GET route or query parameter needs a request in `scripts/verify/requests.js`, or its reason for none there; a
test fails without one.
