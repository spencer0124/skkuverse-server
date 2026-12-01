import type { NoticeDoc } from "../notices.document";

/** SEE: docs/decisions/0005-notice-dispatch-content-group.md: a copy of the same article on another board. */
export type NoticeCopyRef = Pick<NoticeDoc, "sourceId" | "articleNo" | "date" | "sourceUrl">;

export type NoticeDetailRow = Pick<
  NoticeDoc,
  | "_id" | "sourceId" | "articleNo" | "title" | "category" | "author" | "department" | "date" | "views" | "cleanMarkdown"
  | "attachments" | "sourceUrl" | "lastModified" | "crawledAt" | "editCount" | "editHistory" | "summary" | "summaryOneLiner"
  | "summaryType" | "summaryPeriods" | "summaryLocations" | "summaryDetails" | "summaryModel" | "summaryAt"
  | "schedule" | "brief" | "audience" | "refs" | "dupOf"
>;
