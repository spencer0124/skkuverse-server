import { z } from "zod";
import { LEGACY_FIELD_META } from "../notices.constants";

const noticeListItem = z.object({
  id: z.string(),
  sourceId: z.string(),
  articleNo: z.number(),
  title: z.string(),
  category: z.string().nullable(),
  author: z.string().nullable(),
  department: z.string().nullable(),
  date: z.string(),
  views: z.number(),
  sourceUrl: z.string(),
  hasContent: z.boolean(),
  hasAttachments: z.boolean(),
  isEdited: z.boolean(),
  /** WHY: released app versions parse the key as nullable, so it stays and is always null. */
  summary: z.null().meta(LEGACY_FIELD_META),
});

export const noticeList = z.object({
  notices: z.array(noticeListItem),
  /** WHY: opaque to the app: base64url of the last row's (date, _id), handed back as `cursor`. */
  nextCursor: z.string().nullable(),
  hasMore: z.boolean(),
});

export const noticeListMeta = z.object({ count: z.number() });

export type NoticeListItem = z.input<typeof noticeListItem>;
export type NoticeList = z.input<typeof noticeList>;
export type NoticeListMeta = z.input<typeof noticeListMeta>;
