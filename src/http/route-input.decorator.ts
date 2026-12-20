import { createParamDecorator, type ExecutionContext } from "@nestjs/common";
import type { Request } from "express";

export const RouteInput = createParamDecorator((_data: unknown, ctx: ExecutionContext): Record<string, unknown> => {
  const req = ctx.switchToHttp().getRequest<Request>();
  return { ...req.query, ...req.params };
});
