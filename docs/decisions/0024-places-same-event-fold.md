---
title: The Places Map Folds One Event Posted in Several Notices
type: adr
status: accepted
owner: spencer0124
last-updated: 2026-12-20
audience: public
---

# 0024. The Places Map Folds One Event Posted in Several Notices

> Why `GET /v2/notices/places` lists an event once when several boards announce it in separate notices, how it decides that two entries are one event, and why that rule stays out of `dupOf`. Read it before you change the fold, or before you reach for similarity matching anywhere else in notices.

## Status

Accepted 2026-12-18.

## Context

- `GET /v2/notices/places` keeps one notice per `dupOf` cluster (`selectEarliestCopies` in `src/notices/v2/places/notices-v2-places.rules.ts`). The crawler links copies only on an exact key: the same trimmed title and content hash, or the same normalized title and text (umbrella ADR 0014).
- Departments often announce one event in notices of their own, each with its own greeting, title prefix and formatting. Each notice is its own cluster, so the map lists the event once per notice. The 2026-12-16 아동청소년학과·사회학과 공동 학술대회 in 국제관 9B217 showed five times: four department notices and the notice of a co-host.
- Measured on the notices dated 2026-09-01 through 2026-12-16, read on 2026-12-16:
  - 709 notices in 347 clusters store a place id, and they hold 452 placed entries.
  - Entries of different clusters that share a building and a first day form 73 candidate groups.
  - Every pair in those groups was labeled by hand: 415 pairs name the same event, 36 a related call of the same event (a staff call, another session) and 61 a different event.
  - 129 of the 452 entries (28%) repeat an entry of another cluster.
- `dupOf` also feeds the list collapse, the push dispatch's `excludeTopics` and skip, the calendar `UID` and `alsoPostedOn`. A false merge there hides a notice from its board, withholds a push or moves an imported calendar event, and nobody can take back a withheld push. The places map stores nothing and pushes nothing.

## Decision

### D1. The map folds, and `dupOf` stays exact

The fold is a step of the places response and nothing else. No stored field changes. Every other reader of `dupOf` keeps its exact clusters.

Umbrella ADR 0012 D6 shows one copy per `dupOf` group, and its consequences record cross-board grouping as a candidate. The map still reads one copy per group, then folds groups that describe one event.

### D2. Two entries are one event when four things hold

Within one building, an entry folds into an entry of another notice when all of these hold:

1. **The same first occurrence in the window.** The first occurrences fall on the same day: the day they start, or the day they end for an entry with only a deadline. They also start at the same time, and two entries with no start time match each other.
2. **The same `status`.** A cancelled entry never folds into a scheduled one, so a cancellation stays on the map. The measured rule in D4 did not test this condition. The condition can only remove folds.
3. **Different notices.** Two entries of one notice never fold together, so a group holds at most one entry of each notice.
4. **Similar item titles.** The character-bigram Jaccard similarity of the two titles is at least `MIN_SAME_EVENT_TITLE_SIMILARITY`, 0.2.

The title is the schedule item's `title`, which the crawler's model writes as a short noun phrase. The notice title is not used. The similarity works on normalized titles. Normalization does these steps in order:

1. Remove bracketed text (`[…]`, `【…】`, `<…>`) and corner quotes (`「」`, `『』`).
2. Remove dates and times, such as `2026.12.16`, `12/16`, `12월 16일`, `2026년`, `(수)`, `13:00` and `1시 30분`.
3. Remove every character that is not a Hangul syllable, a Latin letter or a digit.
4. Lowercase the result.

The similarity is the number of shared two-character pieces divided by the number of distinct pieces in both titles. Character pieces need no Korean tokenizer. They also ignore the spacing and word order that differ between notices: `사회학과-아동청소년학과 공동학술대회` against `2026 아동청소년학과·사회학과 공동 학술대회` shares 14 of 20 distinct pieces and scores 0.70. A bare year such as `2026` stays, because only `2026년` is a date pattern.

### D3. The earliest notice leads, and the others stay one tap away

The fold takes a building's entries in posting order, by the notice's `_id`. The first entry leads its group. A later entry joins the first group whose lead it matches and that holds no entry of its notice. It is compared with the lead only. So every folded entry matches its lead, and two folded entries need not match each other.

The response serves the lead as it serves any entry today. It lists the folded entries under the lead in `foldedNotices`, as `{ notice, itemId }`, so the app can still open each notice.

### D4. The evidence for the rule

Each rule below starts from the 512 labeled pairs, which share a building and a first day:

| Rule | Same event kept (of 415) | Related call folded (of 36) | Different event folded (of 61) |
| --- | --- | --- | --- |
| Building and first day | 415 | 36 | 61 |
| Room and first day | 410 | 16 | 6 |
| Room, first day and start time | 405 | 4 | 3 |
| Item-title similarity of at least 0.3 | 401 | 14 | 0 |
| **Building, first day, start time and item-title similarity of at least 0.2 (chosen)** | **401** | **4** | **0** |

- Item-title similarity has a median of 1.00 for the same event, 0.29 for a related call and 0.00 for a different event.
- Notice-title similarity has a median of 0.74, 1.00 and 0.00. Sessions and staff calls of one notice share its title, so that signal folds them.
- The posting gap and `articleNo` separate nothing.
- The chosen rule folds 123 of the 452 entries, and 120 of those are true repeats.
- The rule keys on the building, not the room, so that a notice that names only the building still meets a notice that names the room.

The rule misses 14 same-event pairs:

- Six have no start time on one side, or start minutes apart. Examples are a post written after the event and 08:30 against 08:50.
- The rest name the event differently: an acronym against its full name, an English notice against a Korean one, and a co-host's notice titled by its own session.

### Rejected

- **Widening the `dupKeys` normalization** to drop title prefixes and greetings. It moves every reader of `dupOf`, which umbrella ADRs 0001 and 0014 reject for a false merge. It also does not fold this case, because the department notices differ in their text.
- **Embedding similarity.** Measured on 2026-12-18 on the same 512 pairs with `voyage-4-large` through the database's automated embedding. One embedding covered the item title. Another covered the notice title and the first 1,500 characters of the text.
  - Inside the block of building, first day and start time, the embeddings separate the same event from a different event about as well as the bigram does: an AUC of 0.990 and 0.989, against 0.989.
  - They separate the same event from a related call worse: 0.777 and 0.792, against 0.910.
  - As a rescue for bigram misses (a title similarity of at least 0.2, or a text embedding score of at least 0.78), they keep 405 same-event pairs instead of 401. All four rescued pairs come from two events.
  - They still miss the co-host's notice. Its scores of 0.743 to 0.755 sit below two different-event pairs at 0.756 and 0.758.
  - Four pairs do not pay for a stored vector per notice and a crawler step to keep it.
- **Lexical similarity of whole notices** (`moreLikeThis` over a Korean analyzer). On the 학술대회 it scores the department notices at 71% to 98% of the self score. It scores the co-host's notice at 22%, below an unrelated seminar of the same department at 31%. Shared office greetings raise the score of any two notices from one office. The labeled set was not measured this way.
- **A model that judges each candidate pair.** The pairs it could still win are the eight that name the event differently, four of which embeddings already rescue. The route answers from a cached read, so a model call per request does not fit. The judgment would be a field the crawler writes, which is the candidate umbrella ADR 0012 records. It waits until those misses matter.
- **Notice-title similarity.** It folds the sessions and staff calls of one notice, whose titles are identical.

## Consequences

- The map lists fewer entries. In the measured period, 123 of 452 entries fold, and 120 of them are true repeats. The 국제관 학술대회 shows as two entries: one for the four department notices, with three in `foldedNotices`, and one for the co-host's 라운드테이블.
- Four related-call pairs fold into the event they belong to, such as a staff call at the same place and time.
- A building ranks by its entries after the fold, so repeats no longer raise a building in the list.
- A client that does not read `foldedNotices` loses the way to the folded notices on the map. They stay on their boards' lists and in search.
- One person labeled one period, and the 61 different-event pairs come from about 25 groups. When someone reports a wrong fold, measure it again and add the case to the rule's spec.

## Related

- [ADR 0031, D4](0031-notice-v2-reads.md): why one cached read answers every window of the route.
- [0005-notice-dispatch-content-group.md](0005-notice-dispatch-content-group.md): why push grouping is exact.
- Umbrella ADRs 0001, 0012 and 0014 (`skkuverse/docs/decisions/`): who writes `dupOf`, and its exact keys.
