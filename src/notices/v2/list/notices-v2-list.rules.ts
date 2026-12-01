import { STORED_LIST_TITLE_VERSION } from "./notices-v2-list.constants";

export function toListTitle(stored: unknown): string | null {
  if (typeof stored !== "object" || stored === null) return null;
  const { text, version } = stored as { text?: unknown; version?: unknown };
  return version === STORED_LIST_TITLE_VERSION && typeof text === "string" && text !== "" ? text : null;
}
