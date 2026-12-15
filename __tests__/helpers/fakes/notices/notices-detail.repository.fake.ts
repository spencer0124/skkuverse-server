/**
 * In-memory NoticesDetailRepository over `docs`, with the real reads' filters (pinned in
 * notices-detail.repository.spec.ts): the notice of that source and article number, or the notice with that share
 * code, unless soft-deleted, with only the fields of DETAIL_PROJECTION. `listCopies` follows its pinned read too:
 * the undeleted notices of one `dupOf` but the notice itself, as the fields of COPY_PROJECTION, by source and id.
 */
import type { ObjectId } from "mongodb";
import type { NoticeCopyRef, NoticeDetailRow } from "../../../../src/notices/detail/notices-detail.document";
import { DETAIL_PROJECTION } from "../../../../src/notices/detail/notices-detail.query";
import type { NoticesDetailRepository } from "../../../../src/notices/detail/notices-detail.repository";
import type { NoticeDoc } from "../../../../src/notices/notices.document";
import type { PublicOf } from "../public-of";

/** An inclusion projection: only the listed fields that the document has. */
const project = (doc: NoticeDoc): NoticeDetailRow =>
  Object.fromEntries(Object.keys(DETAIL_PROJECTION).filter((f) => Object.hasOwn(doc, f)).map((f) => [f, doc[f as keyof NoticeDoc]])) as unknown as NoticeDetailRow;

export class FakeNoticesDetailRepository implements PublicOf<NoticesDetailRepository> {
  docs: NoticeDoc[] = [];

  async findNotice(sourceId: string, articleNo: number): Promise<NoticeDetailRow | null> {
    const doc = this.docs.find((stored) => stored.sourceId === sourceId && stored.articleNo === articleNo && stored.isDeleted !== true);
    return doc ? project(doc) : null;
  }

  async findNoticeByShareCode(code: string): Promise<NoticeDetailRow | null> {
    const doc = this.docs.find((stored) => stored.shareCode === code && stored.isDeleted !== true);
    return doc ? project(doc) : null;
  }

  async listCopies(dupOf: ObjectId, excludeId: ObjectId): Promise<NoticeCopyRef[]> {
    return this.docs
      .filter((stored) => stored.dupOf?.equals(dupOf) === true && !stored._id.equals(excludeId) && stored.isDeleted !== true)
      .sort((a, b) => (a.sourceId < b.sourceId ? -1 : a.sourceId > b.sourceId ? 1 : a._id.toHexString().localeCompare(b._id.toHexString())))
      .map(({ sourceId, articleNo, date, sourceUrl }) => ({ sourceId, articleNo, date, sourceUrl }));
  }
}
