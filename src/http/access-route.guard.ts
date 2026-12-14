import { Injectable, type CanActivate, type ExecutionContext } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { Request } from "express";
import { AccessPolicy, type AccessClass } from "../perimeter/perimeter.ports";
import { AppError } from "./app.error";
import { toPerimeterRequest } from "./perimeter-request.mapper";

export const ACCESS_ROUTE_METADATA = "skkuverse:access-route";

// SEE: docs/decisions/0023-perimeter-ports.md ("D1. Nine ports, one file") — a guard, so a refusal answers before any
// pipe reads the query or the body, and after the middleware that set the principal, which rejects a bad token first.
@Injectable()
export class AccessRouteGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly policy: AccessPolicy,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const route = `${context.getClass().name}.${context.getHandler().name}`;
    const accessClass = this.reflector.get<AccessClass | undefined>(ACCESS_ROUTE_METADATA, context.getHandler());
    if (accessClass === undefined) throw new Error(`${route} takes AccessRouteGuard without @AccessRoute`);
    const req = context.switchToHttp().getRequest<Request>();
    if (req.principal === undefined) throw new Error(`${route} reached AccessRouteGuard without a principal: bind RequestAuthenticationMiddleware on its path`);
    const decision = this.policy.decide(accessClass, req.principal, toPerimeterRequest(req));
    if (decision.allowed) return true;
    throw decision.reason === "unauthenticated" ? new AppError("UNAUTHORIZED", "authentication required", 401) : new AppError("FORBIDDEN", "access denied", 403);
  }
}
