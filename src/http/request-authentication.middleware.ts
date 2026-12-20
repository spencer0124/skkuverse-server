import { Injectable, type NestMiddleware } from "@nestjs/common";
import type { NextFunction, Request, Response } from "express";
import { setResponseTime } from "../infra/response-time";
import { RequestAuthenticator } from "../perimeter/perimeter.ports";
import { toPerimeterRequest } from "./perimeter-request.mapper";

@Injectable()
export class RequestAuthenticationMiddleware implements NestMiddleware {
  constructor(private readonly authenticator: RequestAuthenticator) {}

  async use(req: Request, res: Response, next: NextFunction): Promise<void> {
    const { accessLogFields, ...authentication } = await this.authenticator.authenticate(toPerimeterRequest(req));
    req.accessLogFields = accessLogFields;
    if (authentication.kind === "rejected") {
      setResponseTime(req, res);
      res.status(401).json({ error: { code: "AUTH_INVALID", message: "Invalid auth token" } });
      return;
    }
    req.principal = authentication;
    next();
  }
}
