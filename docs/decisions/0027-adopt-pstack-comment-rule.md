---
title: Adopt pstack's Comment Rule
type: adr
status: accepted
owner: spencer0124
last-updated: 2026-12-20
audience: public
---

# 0027. Adopt pstack's Comment Rule

> Which comments `src/` keeps, where the information in every other comment goes, and which checks changed. It supersedes [ADR 0010, D10](0010-server-architecture.md). Read it before you write, keep, move or delete a comment.

## Status

Accepted 2026-12-20 (owner). Supersedes [ADR 0010, D10](0010-server-architecture.md).

## Context

[ADR 0010, D10](0010-server-architecture.md) allowed a comment in `src/` only when it opened with one of five tags: `QUIRK(<system>):`, `CONTRACT(<repo>):`, `EVIDENCE:`, `WHY:` or `SEE: docs/<path>`. The `comment-tags` test checked the prefix of each comment. No test checked that the text after the prefix was still true. [ADR 0026](0026-keep-no-record-of-app-api-use.md) found that 12 of the 19 app files that `CONTRACT(skkuverse-app)` comments cited no longer existed.

A tagged comment also keeps its information where no failure shows it. A quirk that no client test pins, a measurement that no ADR records and a contract that the producer's code already defines can all drift while every check passes.

pstack's `no-comments` rule keeps five kinds of comment and deletes the rest ([`agents/comment-sicko.md`](https://github.com/cursor/plugins/blob/main/pstack/agents/comment-sicko.md), [`skills/no-comments/SKILL.md`](https://github.com/cursor/plugins/blob/main/pstack/skills/no-comments/SKILL.md)). The owner chose that rule over this repository's own variant.

## Decision

### D1. Only five kinds of comment stay, and none carries a tag

A comment in `src/` stays only when it is one of these:

1. A license header.
2. Non-obvious behavior forced by an external dependency, platform, vendor or protocol that this repository cannot reshape.
3. `prettier-ignore`, or a lint suppression whose rule is faulty, pedantic or style-only.
4. A doc comment that defines a public API contract.
5. An issue or RFC link that explains a constraint code cannot express. A bare ADR path counts as such a link.

A kept comment carries no tag. A surprise in this repository's own code is not on the list: rename, extract or retype the code until the behavior is obvious without a comment.

### D2. Move the information to where a failure would show it, else delete the comment

The information in every other comment moves to the place where a failure would show it, and then the comment is deleted. Information with no such place is deleted with the comment.

| The comment holds | Where its information goes |
| --- | --- |
| An external API's shape | A recorded-response test whose name states the behavior |
| A value constraint | The message of an existing check |
| A measurement | An ADR |
| Another repository's or system's behavior (the crawler, the push function, the app) | Nowhere. An agent reads that code directly |
| A `CONTRACT(<repo>)` | Nowhere. The producer's code is the one canonical shape |
| A `SEE:` summary | The target doc, when the doc lacks it |
| A decision citation | The header of the test that enforces the decision |
| A `SEE:` pointer above `@Module` | Nowhere |
| The reason for a behavior policy | A test name |
| A sentence copied into several places | A named helper |
| A restatement of the code | Nowhere |

### D3. The checks that required a comment or a tag are removed, and the bans stay

Removed:

- `comment-tags`: every comment in `src/` opened with one of the five tags, and `CONTRACT_REPOS` listed the repositories a `CONTRACT` could name.
- `module-docs`: the `// SEE: docs/explanation/<module>-architecture.md` line above `@Module`. This amends [ADR 0010, D14](0010-server-architecture.md). `.claude/rules/<module>.md` still points an agent at the module's doc.
- `glossary-coverage`: each `QUIRK(<system>)` in a module's comments needed its system in the Quirk tag column of the module doc. The format of that column's cells is still checked.
- `repository-reads`: a `CONTRACT(<writer>):` comment on a `.document` type no longer switches on the projection and parse check. A type is written outside `src/` when a repository reads it and no `src/` repository inserts or upserts a document of it. The derived set equals the set the tags switched on, `NoticeDoc` included. The rule of [ADR 0010, D2](0010-server-architecture.md) is unchanged.
- `english-comments`: a tag no longer drops out of the count of a comment's English words.

Kept, because each ban holds under D1:

- `comment-blocks`: at most three lines of text per comment in `src/`.
- `history-comments`, `section-comments` and `route-comments`: no history, no section divider and no restated route.
- `shared-comments`: a comment in a shared layer names no feature.
- `english-comments`: no Hangul outside product copy and code spans.
- `paths`: a `docs/` path or section that a comment cites exists.
- `max-lines` counts comment lines ([ADR 0010, D9](0010-server-architecture.md)).

The exceptions stay as they were. Specs follow `.claude/rules/tests.md`, and the hash-locked vendored files are not checked.

### D4. New prevention rules come after the cleanup

This decision adds no ban. No check refuses the old tags or the name of a repository in a comment. After the module cleanups land, the owner reviews which new checks to add.

Rejected:

- **Keeping the tags beside the keep list.** A tag check sees the prefix and nothing after it, so a stale `CONTRACT` passes as easily as a true one.
- **"Read in `src/` and never written in `src/`" as the `repository-reads` switch.** It drops `NoticeDoc`: the dispatch stamps push fields on notices that the crawler creates.
- **A marker in `src/` that names each type written outside `src/`.** The repositories' write calls already say which types `src/` creates, and a marker is one more fact to keep in step with them.

## Consequences

- Each module's cleanup deletes or moves its comments under D1 and D2.
- `CLAUDE.md`, `.claude/rules/` and `.coderabbit.yaml` state D1 and D2 and name no tag.
- The Context table of each module doc still has a Quirk tag column, and `docs/_module-template.md` still defines it. No comment fills it any more. Dropping the column changes the template, every module doc and `CONTEXT_HEADER` in `__tests__/helpers/architecture/module-docs.ts` in one change.
- Size caps count comment lines, so a cleanup that shrinks the worst file of a role, or a file with its own cap, makes `size-ratchets` ask for a lower cap in `__tests__/architecture/caps/role-max-lines.json`, `__tests__/architecture/exemptions/size-caps.json` or `eslint.config.js`.
