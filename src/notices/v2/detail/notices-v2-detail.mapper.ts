import type { NoticeCopyRef } from "../../detail/notices-detail.document";
import type { NoticeParts } from "../../detail/notices-detail.types";
import type { LinkPreview } from "../../link-previews/notices-link-previews.types";
import { textOrNull } from "../../notices.mapper";
import type { SourceConfig } from "../../notices.types";
import type { NoticeDetailV2 } from "./notices-v2-detail.wire";

interface DetailV2Context {
  previews: ReadonlyMap<string, LinkPreview>;
  copies: readonly NoticeCopyRef[];
  sourceById: ReadonlyMap<string, SourceConfig>;
}

export function toDetailV2({ doc, schedule, blocks }: NoticeParts, { previews, copies, sourceById }: DetailV2Context): NoticeDetailV2 {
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
  };
}

// WHY: a source the config lacks means the crawler's config shipped ahead of this server; a guessed name would reach the sheet unnoticed.
function sourceNameOf(sourceById: ReadonlyMap<string, SourceConfig>, sourceId: string): string {
  const source = sourceById.get(sourceId);
  if (source === undefined) throw new Error(`copy of the notice: unknown source ${sourceId}`);
  return source.name;
}
