import pino, { type Logger, type LoggerOptions } from "pino";
import { loggerOptions } from "./logger-options";

const isTest = process.env.NODE_ENV === "test";
const isProduction = process.env.NODE_ENV === "production";

function buildTransport(): LoggerOptions["transport"] {
  if (isTest || isProduction) return undefined;
  return { target: "pino-pretty", options: { colorize: true } };
}

const transport = buildTransport();

const logger: Logger = pino({
  ...loggerOptions(),
  level: isTest
    ? "silent"
    : process.env.LOG_LEVEL || (isProduction ? "info" : "debug"),
  ...(transport ? { transport } : {}),
});

export = logger;
