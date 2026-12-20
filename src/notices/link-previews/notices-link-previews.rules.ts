import type { LinkPreviewDoc } from "./notices-link-previews.document";

export const isServedPreview = <Doc extends Pick<LinkPreviewDoc, "status" | "title">>(doc: Doc): doc is Doc & { title: string } => doc.status === "ok" && !!doc.title;
