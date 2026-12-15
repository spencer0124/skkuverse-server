import { z } from "zod";
import { noticesConfig } from "../../notices.config";

export const noticeDetailRequestV2 = z.object({
  sourceId: z.string().refine((id) => noticesConfig.sourceById.has(id), {
    error: (issue) => `unknown sourceId: ${String(issue.input)}`,
  }),
  articleNo: z
    .string()
    .regex(/^\d+$/, { error: "articleNo must be numeric" })
    .transform((s) => Number(s)),
});

export type NoticeDetailRequestV2 = z.output<typeof noticeDetailRequestV2>;

export const noticeShareRequestV2 = z.object({
  code: z.string().regex(/^[A-Za-z0-9_-]{8}$/, { error: "code must be 8 characters from A-Z, a-z, 0-9, _ and -" }),
});

export type NoticeShareRequestV2 = z.output<typeof noticeShareRequestV2>;
