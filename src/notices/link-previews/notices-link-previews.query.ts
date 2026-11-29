import type { LinkPreviewDoc } from "./notices-link-previews.document";

export const LINK_PREVIEW_PROJECTION = { _id: 1, status: 1, title: 1, siteName: 1 } as const satisfies Record<keyof LinkPreviewDoc, 1>;

// WHY: only a page the crawler read (`ok`) is served, so the read leaves the generic and failed documents in the store.
export const toLinkPreviewFilter = (urls: readonly string[]): { _id: { $in: string[] }; status: "ok" } => ({ _id: { $in: [...urls] }, status: "ok" });
