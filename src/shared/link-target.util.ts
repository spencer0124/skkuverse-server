import { ABSOLUTE_HTTPS_RE, ROOT_RELATIVE_PATH_RE } from "./link-target.constants";

const WHITESPACE_RE = /\s/;

// WHATWG URL: `new URL` strips surrounding whitespace, so a pasted trailing newline would otherwise
// validate while the caller serves its own string.
export function isNonEmptyWithoutWhitespace(value: string): boolean {
  return value !== "" && !WHITESPACE_RE.test(value);
}

// WHATWG URL: `origin` ignores userinfo, and in `https://skkuverse.com@evil.com` the userinfo hides the host.
export function hasUserinfo(url: URL): boolean {
  return url.username !== "" || url.password !== "";
}

export function isRootRelativePath(value: string): boolean {
  return ROOT_RELATIVE_PATH_RE.test(value);
}

export function isAbsoluteHttpsUrl(value: unknown): value is string {
  if (typeof value !== "string" || !ABSOLUTE_HTTPS_RE.test(value) || !URL.canParse(value)) return false;
  const url = new URL(value);
  return url.hostname !== "" && !hasUserinfo(url);
}
