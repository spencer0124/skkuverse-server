import { hasUserinfo, isNonEmptyWithoutWhitespace } from "../shared/link-target.util";
import { MEDIA_ORIGIN } from "./origins";

function parseUrl(value: string): URL | null {
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

function namesAnObject(url: URL): boolean {
  return url.pathname !== "/" && url.hash === "";
}

export function isMediaUrl(value: unknown): boolean {
  if (typeof value !== "string" || !isNonEmptyWithoutWhitespace(value)) {
    return false;
  }
  const url = parseUrl(value);
  return url !== null && url.origin === MEDIA_ORIGIN && !hasUserinfo(url) && namesAnObject(url);
}
