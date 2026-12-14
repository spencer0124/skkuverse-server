import { z } from "zod";
import { noticesConfig } from "../notices.config";
import { toSourceIds } from "../notices.rules";
import { listCursor, listLimit, listSearchText } from "../notices.schema";

const isKnownSourceId = (id: string): boolean => noticesConfig.sourceById.has(id);

export const sourceListRequest = z.object({
  sourceId: z.string().refine(isKnownSourceId, { error: (issue) => `unknown sourceId: ${String(issue.input)}` }),
  limit: listLimit,
  cursor: listCursor,
  q: listSearchText,
});

// WHY: a repeated `sourceIds` (an array) reads as none, a 400, as on GET /notices/overview; the ids are comma-joined.
export const multiListRequest = z.object({
  sourceIds: z.unknown().optional().transform((raw) => toSourceIds(typeof raw === "string" ? raw : "", isKnownSourceId)),
  limit: listLimit,
  cursor: listCursor,
  q: listSearchText,
});

export type SourceListRequest = z.output<typeof sourceListRequest>;
export type MultiListRequest = z.output<typeof multiListRequest>;
