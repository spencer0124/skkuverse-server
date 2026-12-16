import { z } from "zod";
import { noticesConfig } from "../../notices.config";
import { NoticesCursorError } from "../../notices.error";
import { toSearchQuery, toSourceIds } from "../../notices.rules";
import type { CursorPayload } from "../../notices.types";
import { CURSOR_MESSAGE, DEFAULT_LIST_LIMIT, MAX_LIST_LIMIT } from "./notices-v2-list.constants";
import { decodeCursor } from "./notices-v2-list.rules";

// WHY: parseInt is the list routes' contract: "12abc" reads as 12, and anything unreadable is the default.
const listLimit = z.unknown().optional().transform((raw) => {
  const parsed = parseInt(raw as string, 10);
  return Math.min(Math.max(Number.isFinite(parsed) ? parsed : DEFAULT_LIST_LIMIT, 1), MAX_LIST_LIMIT);
});

const listCursor = z.unknown().optional().transform((raw, ctx): CursorPayload | null => {
  if (!raw) return null;
  try {
    return decodeCursor(raw);
  } catch (err) {
    if (!(err instanceof NoticesCursorError)) throw err;
    ctx.addIssue({ code: "custom", message: CURSOR_MESSAGE, path: [] });
    return z.NEVER;
  }
});

const listSearchText = z.unknown().optional().transform((raw) => toSearchQuery(raw) ?? undefined);

const isKnownSourceId = (id: string): boolean => noticesConfig.sourceById.has(id);

export const sourceListRequestV2 = z.object({
  sourceId: z.string().refine(isKnownSourceId, { error: (issue) => `unknown sourceId: ${String(issue.input)}` }),
  limit: listLimit,
  cursor: listCursor,
  q: listSearchText,
});

// WHY: a repeated `sourceIds` (an array) reads as none, a 400; the ids are comma-joined.
export const multiListRequestV2 = z.object({
  sourceIds: z.unknown().optional().transform((raw) => toSourceIds(typeof raw === "string" ? raw : "", isKnownSourceId)),
  limit: listLimit,
  cursor: listCursor,
  q: listSearchText,
});

export type SourceListRequestV2 = z.output<typeof sourceListRequestV2>;
export type MultiListRequestV2 = z.output<typeof multiListRequestV2>;
