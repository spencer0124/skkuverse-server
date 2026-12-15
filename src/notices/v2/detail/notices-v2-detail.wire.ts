import { z } from "zod";
import { noticeAudience, noticeBrief, noticeRefs, noticeScheduleItemV2 } from "../../notices.wire";

const attachment = z.object({ name: z.string(), url: z.string() });

// WHY: only a link the crawler read a title of has a preview; the app shows the link alone when it is null.
const linkPreview = z.object({ title: z.string(), siteName: z.string().nullable() });

const noticeRefsV2 = noticeRefs.extend({ links: z.array(z.object({ url: z.string(), domain: z.string(), preview: linkPreview.nullable() })) });

const copyRef = z.object({
  sourceId: z.string(),
  articleNo: z.number(),
  /** WHY: the copy's board name from the notice source config, as the app's source sheet lists it; the tabs config omits boards such as `skku-main`. */
  sourceName: z.string(),
  /** WHY: the copy's own posting day, in the notice's `date` format. */
  date: z.string(),
  /** WHY: the copy's page on its board, which the app opens from the source sheet. */
  sourceUrl: z.string(),
});

export const noticeDetailV2 = z.object({
  sourceId: z.string(),
  articleNo: z.number(),
  title: z.string(),
  /** WHY: the board's own name for the department that posted the notice; null when the crawler stored none. */
  department: z.string().nullable(),
  /** WHY: the posting day, `YYYY-MM-DD`; a board crawled before 2026-08-06 may append a space and `HH:mm`, so read its first ten characters. */
  date: z.string(),
  /** WHY: the board's own view count as of the last crawl. */
  views: z.number(),
  /** WHY: the notice's page on its board, which the app opens when there is no body and sends as the attachment proxy's referer. */
  sourceUrl: z.string(),
  /** WHY: true once the crawler has seen the notice's content change after its first save. */
  isEdited: z.boolean(),
  /** WHY: null when the crawler could not fetch the body; the app then opens `sourceUrl`. */
  contentMarkdown: z.string().nullable(),
  attachments: z.array(attachment),
  // WHY: null when the notice has no schedule, an empty one or one the schema refuses: the app then shows no timeline.
  schedule: z.array(noticeScheduleItemV2).nullable(),
  // WHY: each block is null when the notice stores none, an empty one or one the schema refuses, so the app tests one thing.
  brief: noticeBrief.nullable(),
  audience: noticeAudience.nullable(),
  refs: noticeRefsV2.nullable(),
  /** WHY: the cluster's other undeleted copies, by source id then id; empty when the notice is alone. The app opens each at its own detail or lists it in the source sheet. */
  alsoPostedOn: z.array(copyRef),
  /** WHY: the notice's page on the web, the first-party origin, `/p/notices/` and the notice's share code, which the app shares. */
  shareUrl: z.string(),
});

export type NoticeDetailV2 = z.input<typeof noticeDetailV2>;

// WHY: the card is what a notice shows when its article-number link is not marked shared: its title and its page on the board, no body.
const noticeCardV2 = z.object({ title: z.string(), sourceUrl: z.string() });

/** WHY: `full` carries the whole detail, `card` the title and the board page only; the page tells them apart by `access`. */
export const noticePublicV2 = z.discriminatedUnion("access", [
  z.object({ access: z.literal("full"), notice: noticeDetailV2 }),
  z.object({ access: z.literal("card"), notice: noticeCardV2 }),
]);

export type NoticePublicV2 = z.input<typeof noticePublicV2>;
