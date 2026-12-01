import type { NoticeDoc } from "../notices.document";

// QUIRK(atlas): the `$regexFind` of a find projection answers `{ match, idx, captures }`, or null for no match and for a body that is null or absent.
export interface FirstImageMatch {
  captures: string[];
}

export type NoticeListRow = Pick<
  NoticeDoc,
  | "_id" | "sourceId" | "articleNo" | "title" | "category" | "author" | "department" | "date" | "views" | "sourceUrl"
  | "attachments" | "contentHash" | "editCount" | "crawledAt" | "summary" | "summaryOneLiner" | "summaryType"
  | "summaryPeriods" | "summaryAt" | "summaryVersion" | "summaryApplication" | "summaryDates"
  | "dupOf" | "listTitle"
> & { firstImage?: FirstImageMatch | null };

export type ClusterMember = Pick<NoticeDoc, "_id" | "dupOf">;

export type ScannedRow = Pick<NoticeDoc, "_id" | "dupOf" | "date" | "crawledAt">;
