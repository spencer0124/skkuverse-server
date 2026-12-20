import os from "os";
import pino, { type LoggerOptions } from "pino";
import { currentLogContext } from "./log-context";
import { REDACT_PATHS, serializeError } from "./log-redact";
import { envRoleLabel } from "./required-env";

export function loggerOptions(): LoggerOptions {
  return {
    base: {
      pid: process.pid,
      hostname: os.hostname(),
      service: "skkuverse-server",
      role: envRoleLabel(process.env),
    },
    timestamp: pino.stdTimeFunctions.isoTime,
    formatters: {
      level: (label) => ({ level: label }),
    },
    // pino's default mixinMergeStrategy is Object.assign(mixinObject, lineFields), so
    // returning the store itself would write each line's fields into every later line of the request.
    mixin: () => ({ ...currentLogContext() }),
    serializers: { err: serializeError },
    redact: { paths: REDACT_PATHS, censor: "[REDACTED]" },
  };
}
