/**
 * QUIRK(pino-http): its default serializer logs every header, so a header, query value or error field is
 * logged only if named here.
 */
import { stdSerializers } from "pino";
import type { IncomingMessage } from "http";

// WHY: not x-app-version or x-platform: customProps logs them as top-level appVersion / platform.
export const LOGGED_REQUEST_HEADERS = [
  "user-agent",
  "accept-language",
  "cf-ray",
  "cf-ipcountry",
] as const;

const SECRET_PARAM = /key|token|secret|password|passwd|signature|sig$|auth|session/i;

const REDACTED = "[REDACTED]";

// QUIRK(seoul-open-api): Seoul's open APIs take the key as the path segment before the response type
// (`<host>/<prefix>/<key>/json/<service>/...`), where no parameter name shows it.
const PATH_KEY_HOST = /(^|\.)seoul\.go\.kr$/i;
const RESPONSE_TYPE_SEGMENT = /^(json|xml|xmlf|xls|xlsf)$/i;

/**
 * QUIRK(axios): an error carries its request config (headers with cookies, a URL with a service key)
 * under `config`, and the raw socket objects under `request` / `response`.
 */
const DROPPED_ERROR_KEYS = new Set(["config", "request", "response", "headers"]);

const MAX_ERROR_DEPTH = 4;

export function maskUrl(url: string): string {
  let parsed: URL;
  try {
    parsed = new URL(url, "http://placeholder.invalid");
  } catch {
    return url.split("?")[0] ?? "";
  }
  for (const name of [...parsed.searchParams.keys()]) {
    if (SECRET_PARAM.test(name)) parsed.searchParams.set(name, REDACTED);
  }
  const absolute = /^[a-z][a-z0-9+.-]*:\/\//i.test(url);
  const prefix = absolute ? `${parsed.protocol}//${parsed.host}` : "";
  const pathname = absolute && PATH_KEY_HOST.test(parsed.hostname) ? maskPathKey(parsed.pathname) : parsed.pathname;
  return `${prefix}${pathname}${parsed.search}`;
}

function maskPathKey(pathname: string): string {
  const segments = pathname.split("/");
  const isKeySegment = (index: number): boolean => index > 0 && RESPONSE_TYPE_SEGMENT.test(segments[index + 1] ?? "");
  return segments.map((segment, index) => (isKeySegment(index) ? REDACTED : segment)).join("/");
}

export function maskQuery(query: string): string {
  const params = new URLSearchParams(query);
  for (const name of [...params.keys()]) {
    if (SECRET_PARAM.test(name)) params.set(name, REDACTED);
  }
  return params.toString();
}

export function pickHeaders(
  headers: Record<string, string | string[] | undefined>,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const name of LOGGED_REQUEST_HEADERS) {
    const value = headers[name];
    if (value !== undefined) out[name] = Array.isArray(value) ? value.join(", ") : value;
  }
  return out;
}

interface LoggedRequest {
  id: unknown;
  method: string | undefined;
  url: string;
  ip: string | undefined;
  headers: Record<string, string>;
}

/**
 * QUIRK(pino-http): the serializer gets a wrapped request whose `raw` is the Express request, and `ip`
 * (resolved through `trust proxy`) is only on the raw one.
 */
export function serializeRequest(req: {
  id?: unknown;
  method?: string;
  url?: string;
  headers?: Record<string, string | string[] | undefined>;
  remoteAddress?: string;
  raw?: IncomingMessage & { ip?: string; originalUrl?: string };
}): LoggedRequest {
  const raw = req.raw;
  return {
    id: req.id,
    method: req.method,
    url: maskUrl(raw?.originalUrl ?? req.url ?? ""),
    ip: raw?.ip ?? req.remoteAddress,
    headers: pickHeaders(req.headers ?? raw?.headers ?? {}),
  };
}

export function serializeResponse(res: { statusCode?: number }): { statusCode?: number } {
  return { statusCode: res.statusCode };
}

function scrub(value: unknown, depth: number): unknown {
  if (value === null || typeof value !== "object") return value;
  if (depth > MAX_ERROR_DEPTH) return "[Truncated]";
  if (Array.isArray(value)) return value.map((v) => scrub(v, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [key, field] of Object.entries(value)) {
    if (DROPPED_ERROR_KEYS.has(key)) continue;
    out[key] = key === "url" && typeof field === "string" ? maskUrl(field) : scrub(field, depth + 1);
  }
  return out;
}

interface AxiosLike {
  isAxiosError?: boolean;
  config?: { method?: string; url?: string; baseURL?: string };
  response?: { status?: number };
}

function axiosHttpFields(axios: AxiosLike): { method?: string; url?: string; status?: number } {
  const url = axios.config?.url;
  return {
    method: axios.config?.method?.toUpperCase(),
    url: url ? maskUrl(new URL(url, axios.config?.baseURL ?? "http://placeholder.invalid").href) : undefined,
    status: axios.response?.status,
  };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && Object.getPrototypeOf(value) === Object.prototype;
}

// QUIRK(pino): stdSerializers.err serializes any field that holds a string `message` as an error, adding `type` and
// `stack`, so each plain-object field it kept is put back as it is, scrubbed the same way.
export function serializeError(err: unknown): unknown {
  if (!(err instanceof Error)) return err;
  const base = scrub(stdSerializers.err(err), 0) as Record<string, unknown>;
  for (const [key, field] of Object.entries(err)) {
    if (key in base && isPlainObject(field)) base[key] = scrub(field, 1);
  }
  const axios = err as Error & AxiosLike;
  if (axios.isAxiosError) base.http = axiosHttpFields(axios);
  return base;
}

// WHY: a second line of defence for objects logged by hand (`logger.info({ headers })`).
export const REDACT_PATHS = [
  "req.headers.authorization",
  "req.headers.cookie",
  'req.headers["x-internal-token"]',
  "headers.authorization",
  "headers.cookie",
  'headers["x-internal-token"]',
  "authorization",
  "cookie",
  "token",
  "idToken",
  "internalToken",
];
