// pino-http's types augment http.IncomingMessage only, which does not reach Express.Request in every
// consumer setup, so `log` is declared here.
import type { Logger } from "pino";
import type { SupportedLang } from "./infra/types";
import type { Authentication, Principal } from "./perimeter/perimeter.ports";

declare global {
  namespace Express {
    interface Request {
      lang?: SupportedLang;
      principal?: Principal;
      accessLogFields?: Authentication["accessLogFields"];
      rawBody?: Buffer;
      log: Logger;
      __startNs?: bigint;
    }
  }
}

export {};
