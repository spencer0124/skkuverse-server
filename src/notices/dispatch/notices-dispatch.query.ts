import type { Document, ObjectId } from "mongodb";
import type { ClaimWindow, PushedCopy, PushedFields, ReleasedFields, SkippedFields } from "./notices-dispatch.types";

// MongoDB's partial filter takes no `$ne`.
const CLAIMABLE = { pushedAt: null } as const;

// `$lt` is false against a missing field.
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

export const CLAIM_SORT = { date: -1, _id: -1 } as const;

export function toClaimUpdate(claimedAt: Date): Document {
  return { $set: { dispatchClaimedAt: claimedAt } };
}

export const PUSHED_COPY_PROJECTION = { _id: 1, sourceId: 1, dupOf: 1, pushedAt: 1 } as const satisfies Record<keyof PushedCopy, 1>;

export function toPushedCopiesFilter(clusterIds: readonly ObjectId[], excludeIds: readonly ObjectId[]): Document {
  return { dupOf: { $in: [...clusterIds] }, pushedAt: { $gt: new Date(0) }, pushSkippedReason: null, _id: { $nin: [...excludeIds] } };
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

export const DISPATCH_PENDING_INDEX = {
  key: CLAIM_SORT,
  options: { name: "dispatch_pending_idx_v3", partialFilterExpression: CLAIMABLE },
} as const;
