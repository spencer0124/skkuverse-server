---
title: Notices API Architecture (split)
type: explanation
status: superseded
owner: spencer0124
last-updated: 2026-12-20
audience: internal
---

# Notices API Architecture (split)

> [!WARNING]
> This document was split by reader need when the docs moved to the Diátaxis layout ([decisions/0001](decisions/0001-adopt-diataxis-docs-structure.md)). Follow the table below. The original text is kept in git history.

| Original section | Moved to |
| --- | --- |
| Requirements, architecture, design decisions, testing, future work | [explanation/notices-architecture.md](explanation/notices-architecture.md) |
| Endpoints, error codes, file map | The `.wire.ts` files under `src/notices/`; the design reasons of the v2 reads are [decisions/0031](decisions/0031-notice-v2-reads.md) |
| Read-only ownership, indexes, the cleaning boundary | ADR 0001 of the umbrella repository `skkuverse`, kept outside this repository (not this repository's [decisions/0001](decisions/0001-adopt-diataxis-docs-structure.md)) |
| FCM dispatch | [decisions/0003-fcm-dispatch-cloud-function-claim-lease.md](decisions/0003-fcm-dispatch-cloud-function-claim-lease.md) |
| Strict config and the pre-deploy dry load | [decisions/0004-strict-config-pre-deploy-dry-load.md](decisions/0004-strict-config-pre-deploy-dry-load.md) |
| Verification checklist | [how-to/verify-notices-changes.md](how-to/verify-notices-changes.md) |

The full docs index is [docs/README.md](README.md).
