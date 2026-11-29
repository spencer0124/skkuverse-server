import type { LinkPreviewDoc } from "./notices-link-previews.document";
import { isServedPreview } from "./notices-link-previews.rules";
import type { LinkPreview } from "./notices-link-previews.types";

export function toLinkPreviews(docs: readonly LinkPreviewDoc[]): Map<string, LinkPreview> {
  return new Map(docs.filter(isServedPreview).map((doc) => [doc._id, { title: doc.title, siteName: doc.siteName || null }]));
}
