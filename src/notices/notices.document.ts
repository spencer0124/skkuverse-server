import type { ObjectId } from "mongodb";

// QUIRK(skkuverse-crawler): one entry per content change it detected, appended when the page's hash moves.
export interface NoticeEdit {
  detectedAt?: Date | string;
  oldHash?: string | null;
  newHash?: string | null;
  oldTitle?: string | null;
  newTitle?: string | null;
  titleChanged?: boolean;
  contentChanged?: boolean;
  source?: string | null;
}

export interface NoticeAttachment {
  name: string;
  url: string;
  referer?: string;
}

// CONTRACT(skkuverse-crawler): the crawler writes notices (skkuverse-crawler/docs/reference/schema/notices.md).
// Hot reads are typed, not parsed (ADR 0010 D2, exemptions/repository-reads.json);
// notices-documents.routes.test.ts serves sampled prod documents through the list and detail reads instead.
export interface NoticeDoc {
  _id: ObjectId;
  sourceId: string;
  articleNo: number;
  title: string;
  date: string;
  crawledAt: Date;
  sourceUrl: string;
  category?: string | null;
  author?: string | null;
  department?: string | null;
  views?: number;
  contentHash?: string | null;
  contentText?: string | null;
  cleanMarkdown?: string | null;
  attachments?: NoticeAttachment[];
  editCount?: number;
  editHistory?: NoticeEdit[];
  lastModified?: string | Date | null;
  isDeleted?: boolean | null;
  // WHY: NoticesDispatchRepository is the only writer of the five push fields (dispatch/).
  pushedAt?: Date | null;
  pushSkippedReason?: "no-topic" | "duplicate" | null;
  pushAttempts?: number;
  dispatchClaimedAt?: Date | null;
  pushError?: string | null;
  // CONTRACT(skkuverse-crawler): the `schedule` of skkuverse/docs/decisions/0012-notice-brief-and-add-ons.md ("D4"), as stored:
  // read it only through NoticesScheduleService, which parses it. Absent until the crawler's schedule stage has run.
  schedule?: unknown;
  // CONTRACT(skkuverse-crawler): the `brief`, `audience` and `refs` of skkuverse/docs/decisions/0012-notice-brief-and-add-ons.md ("D7"), as stored with their evidence:
  // read them only through NoticesBlocksService, which parses them. A `brief` of the retired pipeline may still sit on an old notice, and no `brief-2` one parses it.
  brief?: unknown;
  audience?: unknown;
  refs?: unknown;
  // CONTRACT(skkuverse-crawler): the `listTitle` of skkuverse/docs/decisions/0012-notice-brief-and-add-ons.md ("D7", "D12"), as stored:
  // the list read projects its `text` and `version` only, and `toListTitle` reads them. Absent on a notice crawled before the stage existed.
  listTitle?: unknown;
  // CONTRACT(skkuverse-crawler): skkuverse-crawler/docs/notice-schema.md ("shareCode"): the 8-character random code of the
  // notice's share URL, minted once at insert and unique; a notice stored before the sink minted one got it from a backfill.
  shareCode?: string;
  // CONTRACT(skkuverse-crawler): skkuverse-crawler/docs/notice-schema.md: set by a crawler script on a notice whose
  // article-number link was already shared; absent means false.
  legacyShared?: boolean;
  // CONTRACT(skkuverse-crawler): the `_id` of the earliest copy of this notice, so copies are exactly the notices with
  // equal `dupOf`: the two exact keys are in skkuverse-crawler/docs/notice-schema.md and skkuverse/docs/decisions/0014-exact-duplicate-notices.md.
  // A notice the crawler has not linked yet lacks it.
  dupOf?: ObjectId | null;
}
