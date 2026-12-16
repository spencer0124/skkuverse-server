import type { CursorPayload } from "../notices.types";
import type { NoticeListRow, ScannedRow } from "./notices-list.document";
import type { NoticePage } from "./notices-list.types";

export function encodeCursor(cursor: CursorPayload): string {
  return Buffer.from(JSON.stringify({ d: cursor.d, c: cursor.c, i: cursor.i }), "utf8").toString("base64url");
}

export function toListOrder(listRows: readonly NoticeListRow[], servedRows: readonly Pick<ScannedRow, "_id">[]): NoticeListRow[] {
  const listRowById = new Map(listRows.map((listRow) => [listRow._id.toHexString(), listRow]));
  return servedRows.flatMap((servedRow) => listRowById.get(servedRow._id.toHexString()) ?? []);
}

export function toNextPage(after: Pick<NoticeListRow, "_id" | "date" | "crawledAt"> | undefined): Omit<NoticePage, "items"> {
  if (!after) return { nextCursor: null, hasMore: false };
  return { nextCursor: encodeCursor({ d: after.date, c: new Date(after.crawledAt).toISOString(), i: after._id.toHexString() }), hasMore: true };
}
