import { z } from "zod";
import { noticeAudience, noticeBrief, noticeRefs, noticeScheduleItemV2 } from "../../notices.wire";

const attachment = z.object({ name: z.string(), url: z.string() });

const linkPreview = z.object({ title: z.string(), siteName: z.string().nullable() });

const noticeRefsV2 = noticeRefs.extend({ links: z.array(z.object({ url: z.string(), domain: z.string(), preview: linkPreview.nullable() })) });

const copyRef = z.object({
  sourceId: z.string(),
  articleNo: z.number(),
  sourceName: z.string(),
  date: z.string(),
  sourceUrl: z.string(),
});

export const noticeDetailV2 = z.object({
  sourceId: z.string(),
  articleNo: z.number(),
  title: z.string(),
  department: z.string().nullable(),
  /** `YYYY-MM-DD`; a board crawled before 2026-08-06 may append a space and `HH:mm`, so read the first ten characters. */
  date: z.string(),
  views: z.number(),
  sourceUrl: z.string(),
  isEdited: z.boolean(),
  /** Null when the body could not be fetched. */
  contentMarkdown: z.string().nullable(),
  attachments: z.array(attachment),
  // Null when the notice has no schedule, an empty one or one the schema refuses; the three blocks below follow the same rule.
  schedule: z.array(noticeScheduleItemV2).nullable(),
  brief: noticeBrief.nullable(),
  audience: noticeAudience.nullable(),
  refs: noticeRefsV2.nullable(),
  /** The cluster's other undeleted copies, by source id then id; empty when the notice is alone. */
  alsoPostedOn: z.array(copyRef),
  shareUrl: z.string(),
});

export type NoticeDetailV2 = z.input<typeof noticeDetailV2>;

const noticeCardV2 = z.object({ title: z.string(), sourceUrl: z.string() });

/** `full` carries the whole detail, `card` the title and the board page only. */
export const noticePublicV2 = z.discriminatedUnion("access", [
  z.object({ access: z.literal("full"), notice: noticeDetailV2 }),
  z.object({ access: z.literal("card"), notice: noticeCardV2 }),
]);

export type NoticePublicV2 = z.input<typeof noticePublicV2>;
