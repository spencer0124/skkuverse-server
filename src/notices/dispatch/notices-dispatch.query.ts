import type { Document, ObjectId } from "mongodb";
import type { ClaimWindow, PushedCopy, PushedFields, ReleasedFields, SkippedFields } from "./notices-dispatch.types";

// QUIRK(atlas): the claim filter and DISPATCH_PENDING_INDEX's partial filter share this, so the planner can use the
// index; an equality on null, not `$ne: null`, because a partial filter takes no `$ne`.
const CLAIMABLE = { pushedAt: null } as const;

// WHY: `$not: { $gte }`, not `$lt`, so a fresh notice with no pushAttempts field matches too: `$lt` is false
// against a missing field.
export function toClaimFilter(window: ClaimWindow): Document {
  return {
    ...CLAIMABLE,
    date: { $gte: window.dateFloor },
    pushAttempts: { $not: { $gte: window.maxAttempts } },
    isDeleted: { $ne: true },
    $or: [
      { dispatchClaimedAt: null },
      { dispatchClaimedAt: { $exists: false } },
      { dispatchClaimedAt: { $lt: window.leaseExpiredBefore } },
    ],
  };
}

// WHY: newest first, so a backlog over sweepBatchCap sends today's notices before old ones (umbrella issue 76);
// `_id` orders one day's notices.
export const CLAIM_SORT = { date: -1, _id: -1 } as const;

export function toClaimUpdate(claimedAt: Date): Document {
  return { $set: { dispatchClaimedAt: claimedAt } };
}

export const PUSHED_COPY_PROJECTION = { _id: 1, sourceId: 1, dupOf: 1 } as const satisfies Record<keyof PushedCopy, 1>;

// WHY: `pushSkippedReason: null` leaves out every skip, which sent nothing: a skip's `pushedAt` is only its resolution,
// and counting it would move the window of a push that happened earlier. `$gt`, not `$gte`: a push exactly
// REPOST_PUSH_AFTER_DAYS days old is a repost's, which pushes in full.
export function toPushedCopiesFilter(clusterIds: readonly ObjectId[], since: Date, excludeIds: readonly ObjectId[]): Document {
  return { dupOf: { $in: [...clusterIds] }, pushedAt: { $gt: since }, pushSkippedReason: null, _id: { $nin: [...excludeIds] } };
}

export function toPushedUpdate(fields: PushedFields): Document {
  return { $set: fields, $inc: { pushAttempts: 1 } };
}

export function toSkippedUpdate(fields: SkippedFields): Document {
  return { $set: fields };
}

export function toReleasedUpdate(fields: ReleasedFields): Document {
  return { $set: fields, $inc: { pushAttempts: 1 } };
}

// WHY: keyed on CLAIM_SORT, so the claim reads the index in order with no sort stage. A name keeps the filter it was
// created with (createIndex cannot change it), so a changed filter takes a new name.
export const DISPATCH_PENDING_INDEX = {
  key: CLAIM_SORT,
  options: { name: "dispatch_pending_idx_v3", partialFilterExpression: CLAIMABLE },
} as const;
