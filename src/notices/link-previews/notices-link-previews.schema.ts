import { z } from "zod";
import type { LinkPreviewDoc } from "./notices-link-previews.document";

// WHY: the status stays an open string, so a status the crawler adds later parses and is served as no preview.
export const storedLinkPreview = z.object({
  _id: z.string().min(1),
  status: z.string(),
  title: z.string().nullish(),
  siteName: z.string().nullish(),
}) satisfies z.ZodType<LinkPreviewDoc>;
