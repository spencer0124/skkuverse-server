// Must stay the first import: the Sentry SDK instruments http and Express as they are loaded.
import "./instrument";
import "reflect-metadata";

import * as Sentry from "@sentry/nestjs";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import logger from "./infra/logger";
import config from "./infra/config";
import { closeClient, ping as pingDb } from "./infra/db";
import { AppModule } from "./app.module";
import { bootstrapHttpApp } from "./http/http-app.bootstrap";
import { RAW_BODY_ROUTE_PATHS } from "./miniapps/notifications/miniapps-notifications.constants";

const SHUTDOWN_TIMEOUT_MS = 5000;
const SENTRY_FLUSH_MS = 2000;

async function pingDatabase(): Promise<void> {
  try {
    await pingDb();
    logger.info({ event: "db.connected" }, "MongoDB connected");
  } catch (err) {
    logger.warn({ event: "db.connect_failed", err }, "MongoDB connection failed");
  }
}

function exitOnSignals(app: NestExpressApplication, message: string): void {
  let shuttingDown = false;
  const shutdown = async (signal: NodeJS.Signals): Promise<void> => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ event: "app.shutdown_started", signal }, message);
    const forceExit = setTimeout(() => {
      logger.error({ event: "app.shutdown_timed_out" }, "Shutdown timed out, forcing exit");
      process.exit(1);
    }, SHUTDOWN_TIMEOUT_MS);
    forceExit.unref();
    await app.close();
    await closeClient();
    await Sentry.close(SENTRY_FLUSH_MS);
    process.exit(0);
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}

async function runPoller(app: NestExpressApplication, role: string): Promise<void> {
  logger.info(
    {
      event: "app.poller_mode",
      role,
      perimeter: config.perimeter.mode,
      overlayBuild: config.perimeter.overlayBuild,
      ...config.getSideEffectsSummary(),
    },
    "Running in poller-only mode",
  );
  await app.init();
  exitOnSignals(app, "Shutting down poller...");
}

async function serveHttp(app: NestExpressApplication, role: string): Promise<void> {
  await app.listen(config.port, config.host);
  logger.info(
    {
      event: "app.started",
      mode: config.getModeLabel(),
      port: config.port,
      host: config.host,
      perimeter: config.perimeter.mode,
      overlayBuild: config.perimeter.overlayBuild,
      db: config.mongo.dbName,
      api: config.useProdApi ? "PROD" : "DEV",
      role,
      ...config.getSideEffectsSummary(),
    },
    "Server started (NestJS)",
  );
  exitOnSignals(app, "Shutting down...");
}

async function bootstrap(): Promise<void> {
  const app = await bootstrapHttpApp(
    (adapter, options) => NestFactory.create<NestExpressApplication>(AppModule, adapter, options),
    RAW_BODY_ROUTE_PATHS,
  );
  app.enableShutdownHooks();
  await pingDatabase();
  const role = config.role();
  if (role === "poller") await runPoller(app, role);
  else await serveHttp(app, role);
}

// With the SDK's handlers registered first (instrument.ts) they capture the error and, with these present,
// leave the exit to us; without them a crash never reaches the JSON log.
function exitAfterFlush(): void {
  void Sentry.flush(SENTRY_FLUSH_MS).finally(() => process.exit(1));
}
process.on("uncaughtException", (err, origin) => {
  logger.fatal(
    { event: "process.uncaught_exception", err, origin },
    "Uncaught exception — exiting",
  );
  exitAfterFlush();
});
process.on("unhandledRejection", (reason) => {
  logger.fatal(
    { event: "process.unhandled_rejection", err: reason },
    "Unhandled promise rejection — exiting",
  );
  exitAfterFlush();
});

bootstrap().catch((err) => {
  logger.fatal({ event: "app.bootstrap_failed", err }, "Nest bootstrap failed");
  Sentry.captureException(err);
  exitAfterFlush();
});
