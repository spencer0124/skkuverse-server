import type { ObjectId } from "mongodb";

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
  pushedAt?: Date | null;
  pushSkippedReason?: "no-topic" | "duplicate" | null;
  pushAttempts?: number;
  dispatchClaimedAt?: Date | null;
  pushError?: string | null;
  schedule?: unknown;
  brief?: unknown;
  audience?: unknown;
  refs?: unknown;
  listTitle?: unknown;
  shareCode?: string;
  legacyShared?: boolean;
  dupOf?: ObjectId | null;
}
