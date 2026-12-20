import { z } from "zod";

const noticeListItemV2 = z.object({
  sourceId: z.string(),
  articleNo: z.number(),
  title: z.string(),
  /** Null when none is stored; the app shows `title` then. */
  listTitle: z.string().nullable(),
  department: z.string().nullable(),
  /** `YYYY-MM-DD`; a board crawled before 2026-08-06 may append a space and `HH:mm`, so read the first ten characters. */
  date: z.string(),
  views: z.number(),
  /** The first body image that is no icon, and the page to send as its Referer; null for a notice with none. */
  image: z.object({ url: z.string(), referer: z.string() }).nullable(),
});

export const noticeListV2 = z.object({
  notices: z.array(noticeListItemV2),
  /** Opaque: hand it back as `cursor` for the next page; null on the last. */
  nextCursor: z.string().nullable(),
  hasMore: z.boolean(),
});

export type NoticeListItemV2 = z.input<typeof noticeListItemV2>;
export type NoticeListV2 = z.input<typeof noticeListV2>;
