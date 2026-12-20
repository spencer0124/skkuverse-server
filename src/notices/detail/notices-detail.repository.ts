import { Injectable } from "@nestjs/common";
import type { Collection, ObjectId } from "mongodb";
import config from "../../infra/config";
import { HOT_READ_MAX_TIME_MS } from "../../infra/db";
import { mongoCollection } from "../../infra/mongo";
import type { NoticeDoc } from "../notices.document";
import type { NoticeCopyRef, NoticeDetailRow } from "./notices-detail.document";
import { COPY_PROJECTION, DETAIL_PROJECTION } from "./notices-detail.query";

@Injectable()
export class NoticesDetailRepository {
  findNotice(sourceId: string, articleNo: number): Promise<NoticeDetailRow | null> {
    return this.notices().findOne<NoticeDetailRow>(
      { sourceId, articleNo, isDeleted: { $ne: true } },
      { projection: DETAIL_PROJECTION, maxTimeMS: HOT_READ_MAX_TIME_MS },
    );
  }

  findNoticeByShareCode(code: string): Promise<NoticeDetailRow | null> {
    return this.notices().findOne<NoticeDetailRow>(
      { shareCode: code, isDeleted: { $ne: true } },
      { projection: DETAIL_PROJECTION, maxTimeMS: HOT_READ_MAX_TIME_MS },
    );
  }

  listCopies(dupOf: ObjectId, excludeId: ObjectId): Promise<NoticeCopyRef[]> {
    return this.notices()
      .find<NoticeCopyRef>({ dupOf, _id: { $ne: excludeId }, isDeleted: { $ne: true } }, { projection: COPY_PROJECTION, maxTimeMS: HOT_READ_MAX_TIME_MS })
      .sort({ sourceId: 1, _id: 1 })
      .toArray();
  }

  private notices(): Collection<NoticeDoc> {
    return mongoCollection<NoticeDoc>(config.notices.dbName, config.notices.collections.notices);
  }
}
