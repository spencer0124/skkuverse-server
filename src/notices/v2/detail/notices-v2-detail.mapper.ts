import type { NoticeCopyRef, NoticeDetailRow } from "../../detail/notices-detail.document";
import type { NoticeParts } from "../../detail/notices-detail.types";
import type { LinkPreview } from "../../link-previews/notices-link-previews.types";
import { textOrNull } from "../notices-v2.mapper";
import type { SourceConfig } from "../../notices.types";
import type { NoticeDetailV2, NoticePublicV2 } from "./notices-v2-detail.wire";

interface DetailV2Context {
  previews: ReadonlyMap<string, LinkPreview>;
  copies: readonly NoticeCopyRef[];
  sourceById: ReadonlyMap<string, SourceConfig>;
  webOrigin: string;
}

export function toDetailV2({ doc, schedule, blocks }: NoticeParts, { previews, copies, sourceById, webOrigin }: DetailV2Context): NoticeDetailV2 {
  return {
    sourceId: doc.sourceId,
    articleNo: doc.articleNo,
    title: doc.title,
    department: textOrNull(doc.department),
    date: doc.date,
    views: doc.views ?? 0,
    sourceUrl: doc.sourceUrl,
    isEdited: (doc.editCount || 0) > 0,
    contentMarkdown: doc.cleanMarkdown ?? null,
    attachments: (doc.attachments || []).map(({ name, url }) => ({ name, url })),
    schedule,
    brief: blocks.brief,
    audience: blocks.audience,
    refs: blocks.refs && { ...blocks.refs, links: blocks.refs.links.map((link) => ({ ...link, preview: previews.get(link.url) ?? null })) },
    alsoPostedOn: copies.map(({ sourceId, articleNo, date, sourceUrl }) => ({ sourceId, articleNo, sourceName: sourceNameOf(sourceById, sourceId), date, sourceUrl })),
    shareUrl: shareUrlOf(webOrigin, doc),
  };
}

export const toPublicFull = (notice: NoticeDetailV2): NoticePublicV2 => ({ access: "full", notice });

export const toPublicCard = ({ title, sourceUrl }: NoticeDetailRow): NoticePublicV2 => ({ access: "card", notice: { title, sourceUrl } });

// WHY: a notice with no code means the crawler's mint or backfill missed it; a link built from nothing would reach a sheet unnoticed.
function shareUrlOf(webOrigin: string, { sourceId, articleNo, shareCode }: Pick<NoticeDetailRow, "sourceId" | "articleNo" | "shareCode">): string {
  if (!shareCode) throw new Error(`notice ${sourceId}/${articleNo} has no share code`);
  return `${webOrigin}/p/notices/${shareCode}`;
}

// WHY: a source the config lacks means the crawler's config shipped ahead of this server; a guessed name would reach the sheet unnoticed.
function sourceNameOf(sourceById: ReadonlyMap<string, SourceConfig>, sourceId: string): string {
  const source = sourceById.get(sourceId);
  if (source === undefined) throw new Error(`copy of the notice: unknown source ${sourceId}`);
  return source.name;
}
