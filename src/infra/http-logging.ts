import { randomUUID } from "crypto";
import type { Express, NextFunction, Request, Response } from "express";
import type { IncomingMessage, ServerResponse } from "http";
import type { Logger } from "pino";
import pinoHttp, { type Options } from "pino-http";
import logger from "./logger";
import { runWithLogContext } from "./log-context";
import { serializeError, serializeRequest, serializeResponse } from "./log-redact";

const VALID_REQUEST_ID = /^[A-Za-z0-9._-]{1,64}$/;

function headerValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export function resolveRequestId(headers: IncomingMessage["headers"]): string {
  const supplied = headerValue(headers["x-request-id"]);
  if (supplied && VALID_REQUEST_ID.test(supplied)) return supplied;
  const ray = headerValue(headers["cf-ray"]);
  if (ray && VALID_REQUEST_ID.test(ray)) return ray;
  return randomUUID();
}

export function requestContext(req: Request, res: Response, next: NextFunction): void {
  const id = resolveRequestId(req.headers);
  (req as Request & { id: string }).id = id;
  res.setHeader("X-Request-Id", id);
  runWithLogContext({ reqId: id }, next);
}

export function accessLogLevel(
  _req: IncomingMessage,
  res: ServerResponse,
  err?: Error,
): "error" | "warn" | "info" {
  if (err || res.statusCode >= 500) return "error";
  if (res.statusCode >= 400 && res.statusCode !== 401 && res.statusCode !== 404) return "warn";
  return "info";
}

function isHealthProbe(req: IncomingMessage): boolean {
  return (req.url ?? "").startsWith("/health");
}

// pino writes bindings, `base`, level and time apart from a line's object, so a field of the same name
// writes the key twice and a JSON reader keeps the field.
const LOGGER_KEYS = new Set(["level", "time", "msg", "pid", "hostname", "service", "role", "reqId", "appVersion", "platform", "req", "res", "responseTime", "err", "route"]);

function withAccessLogFields<T extends object>(req: IncomingMessage, line: T): T {
  const fields = (req as IncomingMessage & Pick<Request, "accessLogFields">).accessLogFields;
  if (fields === undefined) return line;
  return { ...Object.fromEntries(Object.entries(fields).filter(([key]) => !LOGGER_KEYS.has(key))), ...line };
}

function withRoute<T extends object>(req: IncomingMessage, line: T): T {
  const route = (req as IncomingMessage & { route?: { path?: unknown } }).route?.path;
  return typeof route === "string" ? { ...line, route } : line;
}

export function httpLoggerOptions(target: Logger = logger): Options {
  return {
    logger: target,
    genReqId: (req) => (req as IncomingMessage & { id?: string }).id ?? randomUUID(),
    serializers: {
      req: serializeRequest,
      res: serializeResponse,
      err: serializeError,
    },
    customLogLevel: accessLogLevel,
    autoLogging: { ignore: isHealthProbe },
    customProps: (req) => ({
      appVersion: req.headers["x-app-version"] || null,
      platform: req.headers["x-platform"] || null,
    }),
    customSuccessObject: (req, _res, line: object) => withRoute(req, withAccessLogFields(req, line)),
    customErrorObject: (...args: Parameters<NonNullable<Options["customErrorObject"]>>) =>
      withRoute(args[0], withAccessLogFields(args[0], args[3] as object)),
  };
}

export function mountRequestLogging(app: Express, target: Logger = logger): void {
  app.use(requestContext);
  app.use(pinoHttp(httpLoggerOptions(target)));
}
