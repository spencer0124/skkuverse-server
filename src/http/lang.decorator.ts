import { createParamDecorator, type ExecutionContext } from "@nestjs/common";
import type { Request } from "express";
import type { SupportedLang } from "../infra/types";

export const Lang = createParamDecorator((_data: unknown, ctx: ExecutionContext): SupportedLang => {
  const { lang } = ctx.switchToHttp().getRequest<Request>();
  if (!lang) throw new Error("req.lang is unset: LangMiddleware did not run before this handler");
  return lang;
});
