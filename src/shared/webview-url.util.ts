import { isAbsoluteHttpsUrl, isRootRelativePath } from "./link-target.util";
import { WEBVIEW_ORIGIN } from "./webview-origin.constants";

const WHITESPACE_RE = /\s/;

export function isOnWebviewOrigin(value: string): boolean {
  try {
    return new URL(value).origin === WEBVIEW_ORIGIN;
  } catch {
    return false;
  }
}

export function toWebviewUrl(value: string): string | null {
  // WHATWG URL: `new URL` strips surrounding whitespace, and this returns the caller's string,
  // so a pasted trailing newline would otherwise reach the client.
  if (value === "" || WHITESPACE_RE.test(value)) return null;

  const absolute = isRootRelativePath(value) ? `${WEBVIEW_ORIGIN}${value}` : value;

  // The WHATWG parser folds `\` and drops control characters before `origin` is read, and
  // `origin` ignores userinfo, so the raw string is held to the https link rule first.
  if (!isAbsoluteHttpsUrl(absolute)) return null;
  const url = new URL(absolute);

  if (url.origin !== WEBVIEW_ORIGIN) return null;

  if (url.pathname === "/" || url.hash !== "") return null;

  return absolute;
}

export function toServedWebviewUrl(value: string): string {
  const url = toWebviewUrl(value);
  if (url === null) throw new Error(`"${value}" passed its web view check but toWebviewUrl refuses it`);
  return url;
}
