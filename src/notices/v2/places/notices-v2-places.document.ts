import type { NoticeDoc } from "../../notices.document";

export type PlacedNoticeRow = Pick<NoticeDoc, "_id" | "sourceId" | "articleNo" | "title" | "department" | "dupOf" | "schedule">;
