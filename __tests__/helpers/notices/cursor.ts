import type { CursorPayload } from "../../../src/notices/notices.types";

/** Reads the payload of a cursor a list page handed back, without the decoder's checks, so a list spec asserts the page and not the v2 decoder. */
export function readCursor(encoded: string | null): CursorPayload {
  return JSON.parse(Buffer.from(encoded as string, "base64url").toString("utf8")) as CursorPayload;
}
