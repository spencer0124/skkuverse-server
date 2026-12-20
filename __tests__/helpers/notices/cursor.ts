import type { CursorPayload } from "../../../src/notices/notices.types";

export function readCursor(encoded: string | null): CursorPayload {
  return JSON.parse(Buffer.from(encoded as string, "base64url").toString("utf8")) as CursorPayload;
}
