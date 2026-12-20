import type { NoticeDoc } from "../notices.document";

// `$regexFind` in a find projection answers null for no match and for a body that is null or absent.
export interface FirstImageMatch {
  captures: string[];
}

export type NoticeListRow = Pick<
  NoticeDoc,
  | "_id" | "sourceId" | "articleNo" | "title" | "department" | "date" | "views" | "sourceUrl"
  | "crawledAt" | "dupOf" | "listTitle"
> & { firstImage?: FirstImageMatch | null };

export type ClusterMember = Pick<NoticeDoc, "_id" | "dupOf">;

export type ScannedRow = Pick<NoticeDoc, "_id" | "dupOf" | "date" | "crawledAt">;
