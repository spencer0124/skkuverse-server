import type { NoticeDoc } from "../notices.document";

/** SEE: docs/decisions/0005-notice-dispatch-content-group.md: a copy of the same article on another board. */
export type NoticeCopyRef = Pick<NoticeDoc, "sourceId" | "articleNo" | "date" | "sourceUrl">;

export type NoticeDetailRow = Pick<
  NoticeDoc,
  | "_id" | "sourceId" | "articleNo" | "title" | "department" | "date" | "views" | "cleanMarkdown"
  | "attachments" | "sourceUrl" | "editCount"
  | "schedule" | "brief" | "audience" | "refs" | "dupOf" | "legacyShared"
> & Required<Pick<NoticeDoc, "shareCode">>;
