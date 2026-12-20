import { Injectable, type OnModuleInit } from "@nestjs/common";
import type { Collection, ObjectId } from "mongodb";
import config from "../../infra/config";
import { HOT_READ_MAX_TIME_MS } from "../../infra/db";
import { ensureIndexesAtBoot, mongoCollection } from "../../infra/mongo";
import type { NoticeDoc } from "../notices.document";
import { CLAIM_SORT, DISPATCH_PENDING_INDEX, PUSHED_COPY_PROJECTION, toClaimFilter, toPushedCopiesFilter, toClaimUpdate, toPushedUpdate, toReleasedUpdate, toSkippedUpdate } from "./notices-dispatch.query";
import type { ClaimWindow, PushedCopy, PushedFields, ReleasedFields, SkippedFields } from "./notices-dispatch.types";

@Injectable()
export class NoticesDispatchRepository implements OnModuleInit {
  onModuleInit(): Promise<void> {
    return ensureIndexesAtBoot("notices.dispatch", () => this.ensureIndexes());
  }

  claimNextPending(window: ClaimWindow, claimedAt: Date): Promise<NoticeDoc | null> {
    return this.notices().findOneAndUpdate(toClaimFilter(window), toClaimUpdate(claimedAt), { sort: CLAIM_SORT, returnDocument: "after" });
  }

  listPushedCopies(clusterIds: readonly ObjectId[], excludeIds: readonly ObjectId[]): Promise<PushedCopy[]> {
    return this.notices().find<PushedCopy>(toPushedCopiesFilter(clusterIds, excludeIds), { projection: PUSHED_COPY_PROJECTION, maxTimeMS: HOT_READ_MAX_TIME_MS }).toArray();
  }

  async recordPushed(id: ObjectId, fields: PushedFields): Promise<void> {
    await this.notices().updateOne({ _id: id }, toPushedUpdate(fields));
  }

  async recordSkipped(id: ObjectId, fields: SkippedFields): Promise<void> {
    await this.notices().updateOne({ _id: id }, toSkippedUpdate(fields));
  }

  async recordReleased(id: ObjectId, fields: ReleasedFields): Promise<void> {
    await this.notices().updateOne({ _id: id }, toReleasedUpdate(fields));
  }

  private async ensureIndexes(): Promise<void> {
    await this.notices().createIndex(DISPATCH_PENDING_INDEX.key, DISPATCH_PENDING_INDEX.options);
  }

  private notices(): Collection<NoticeDoc> {
    return mongoCollection<NoticeDoc>(config.notices.dbName, config.notices.collections.notices);
  }
}
