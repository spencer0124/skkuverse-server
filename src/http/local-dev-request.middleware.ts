import { Injectable, type NestMiddleware } from "@nestjs/common";
import type { NextFunction, Request, RequestHandler, Response } from "express";
import { isLoopbackAddress } from "../shared/ip-address.util";

const PROXY_HEADERS = new Set(["forwarded", "x-real-ip", "via", "cf-connecting-ip"]);

function isProxied(headers: Request["headers"]): boolean {
  return Object.keys(headers).some((name) => PROXY_HEADERS.has(name) || name.startsWith("x-forwarded-"));
}

const HOST_HEADER = /^(?:[A-Za-z0-9.-]+|\[[0-9A-Fa-f:.]+\])(?::\d+)?$/;

function hostnameOf(host: string | undefined): string | null {
  if (!host || !HOST_HEADER.test(host)) return null;
  return new URL(`http://${host}`).hostname.replace(/^\[(.*)\]$/, "$1");
}

function isLoopbackHost(host: string | undefined): boolean {
  const hostname = hostnameOf(host);
  return hostname === "localhost" || (hostname !== null && isLoopbackAddress(hostname));
}

const WEB_ORIGIN = /^https?:\/\/(.*)$/;

function isCrossSite({ origin, "sec-fetch-site": fetchSite }: Request["headers"]): boolean {
  if (origin === undefined) return fetchSite === "cross-site";
  return !isLoopbackHost(WEB_ORIGIN.exec(origin)?.[1]);
}

@Injectable()
export class LocalDevRequestMiddleware implements NestMiddleware {
  use(req: Request, res: Response, next: NextFunction): void {
    if (!isProxied(req.headers) && isLoopbackHost(req.headers.host) && !isCrossSite(req.headers)) {
      next();
      return;
    }
    res.status(403).json({ error: { code: "LOCAL_DEV_ONLY", message: "A local-development server answers requests from this machine only" } });
  }
}

const filter = new LocalDevRequestMiddleware();

export const localDevRequestFilter: RequestHandler = (req, res, next) => filter.use(req, res, next);
