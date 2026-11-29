import type { LinkPreviewDoc } from "./notices-link-previews.document";

// WHY: the crawler's `ok` is a page read with a title of its own; `generic` and `failed` carry nothing worth showing.
export const isServedPreview = <Doc extends Pick<LinkPreviewDoc, "status" | "title">>(doc: Doc): doc is Doc & { title: string } => doc.status === "ok" && !!doc.title;
