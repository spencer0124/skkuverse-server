import type { NestApplicationOptions } from "@nestjs/common";
import { ExpressAdapter, type NestExpressApplication } from "@nestjs/platform-express";
import express from "express";
import helmet from "helmet";
import config from "../infra/config";
import { mountRequestLogging } from "../infra/http-logging";
import { PinoNestLogger } from "../infra/nest-logger";
import { OriginTrust } from "../perimeter/perimeter.ports";
import { corsOptions } from "./cors.config";
import { HttpExceptionFilter } from "./http-exception.filter";
import { jsonBodyOptions } from "./json-body.config";
import { LangMiddleware } from "./lang.middleware";
import { localDevRequestFilter } from "./local-dev-request.middleware";
import { noStoreMiddleware } from "./no-store.middleware";
import { ResponseInterceptor } from "./response.interceptor";

type CreateApp = (adapter: ExpressAdapter, options: NestApplicationOptions) => NestExpressApplication | Promise<NestExpressApplication>;

export async function bootstrapHttpApp(create: CreateApp, rawBodyRoutePaths: readonly string[]): Promise<NestExpressApplication> {
  const expressInstance = express();
  expressInstance.set("trust proxy", 1);
  expressInstance.set("query parser", "simple");
  if (config.perimeter.mode === "local-dev") expressInstance.use(localDevRequestFilter);
  expressInstance.use(helmet());
  mountRequestLogging(expressInstance);
  expressInstance.use(express.json(jsonBodyOptions(rawBodyRoutePaths)));

  const langMiddleware = new LangMiddleware();
  expressInstance.use((req, res, next) => langMiddleware.use(req as never, res as never, next));

  if (!config.cache.enabled) expressInstance.use(noStoreMiddleware);

  const app = await create(new ExpressAdapter(expressInstance), { logger: new PinoNestLogger(), bodyParser: false });

  app.enableCors(corsOptions(app.get(OriginTrust)));

  app.useGlobalInterceptors(new ResponseInterceptor());
  app.useGlobalFilters(new HttpExceptionFilter());
  return app;
}
