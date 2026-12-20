import { MEDIA_ORIGIN } from "./origins";

const WHITESPACE_RE = /\s/;

function parseUrl(value: string): URL | null {
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

// WHATWG URL: `origin` ignores userinfo, so `…@evil.com` needs its own check.
function hasUserinfo(url: URL): boolean {
  return url.username !== "" || url.password !== "";
}

function namesAnObject(url: URL): boolean {
  return url.pathname !== "/" && url.hash === "";
}

export function isMediaUrl(value: unknown): boolean {
  // WHATWG URL: `new URL` strips surrounding whitespace, so a pasted trailing newline would
  // otherwise validate and reach the client as part of the URL.
  if (typeof value !== "string" || value === "" || WHITESPACE_RE.test(value)) {
    return false;
  }
  const url = parseUrl(value);
  return url !== null && url.origin === MEDIA_ORIGIN && !hasUserinfo(url) && namesAnObject(url);
}
