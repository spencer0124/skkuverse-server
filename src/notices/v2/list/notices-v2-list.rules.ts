import { AppError } from "../../../http/app.error";
import { NoticesCursorError } from "../../notices.error";
import type { CursorPayload } from "../../notices.types";
import { MAX_QUERY_CODEPOINTS, MAX_SOURCE_IDS, STORED_LIST_TITLE_VERSION } from "./notices-v2-list.constants";

export function toListTitle(stored: unknown): string | null {
  if (typeof stored !== "object" || stored === null) return null;
  const { text, version } = stored as { text?: unknown; version?: unknown };
  return version === STORED_LIST_TITLE_VERSION && typeof text === "string" && text !== "" ? text : null;
}

// QUIRK(skkuverse-crawler): boards crawled before 2026-08-06 store `date` with a minute; a cursor carries it as stored.
const STORED_DATE_RE = /^\d{4}-\d{2}-\d{2}( \d{2}:\d{2})?$/;
const OID_RE = /^[0-9a-fA-F]{24}$/;

function parseCursorJson(str: unknown): unknown {
  if (typeof str !== "string" || str.length === 0) throw new NoticesCursorError("cursor must be a non-empty string");
  try {
    return JSON.parse(Buffer.from(str, "base64url").toString("utf8"));
  } catch {
    throw new NoticesCursorError("cursor is not valid JSON");
  }
}

const isMatch = (value: unknown, pattern: RegExp): value is string => typeof value === "string" && pattern.test(value);

const isIsoTime = (value: unknown): value is string => typeof value === "string" && !Number.isNaN(Date.parse(value));

// WHY: `c` is unread but validated when present: a malformed one still means a corrupt cursor (ADR 0007).
export function decodeCursor(str: unknown): CursorPayload {
  const parsed = parseCursorJson(str);
  if (!parsed || typeof parsed !== "object") throw new NoticesCursorError("cursor is not an object");
  const { d: day, c: crawledAt, i: id } = parsed as Partial<CursorPayload>;
  if (!isMatch(day, STORED_DATE_RE)) throw new NoticesCursorError("cursor.d must be YYYY-MM-DD or YYYY-MM-DD HH:mm");
  if (crawledAt !== undefined && !isIsoTime(crawledAt)) throw new NoticesCursorError("cursor.c must be a parseable ISO datetime");
  if (!isMatch(id, OID_RE)) throw new NoticesCursorError("cursor.i must be a 24-hex ObjectId");
  return crawledAt === undefined ? { d: day, i: id } : { d: day, c: crawledAt, i: id };
}

// WHY: a code-point count, so 100 emoji pass like 100 letters, and a control character drops the search.
export function toSearchQuery(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  const hasControl = [...trimmed].some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127);
  if (trimmed.length === 0 || hasControl || [...trimmed].length > MAX_QUERY_CODEPOINTS) return null;
  return trimmed;
}

export function toSourceIds(raw: string, isKnown: (id: string) => boolean): string[] {
  const ids = raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (ids.length === 0 || ids.length > MAX_SOURCE_IDS) {
    throw new AppError("INVALID_PARAMS", `sourceIds: 1-${MAX_SOURCE_IDS} comma-separated source IDs required`, 400);
  }
  const unknown = ids.find((id) => !isKnown(id));
  if (unknown !== undefined) throw new AppError("INVALID_SOURCE_ID", `unknown sourceId: ${unknown}`, 400);
  return ids;
}
