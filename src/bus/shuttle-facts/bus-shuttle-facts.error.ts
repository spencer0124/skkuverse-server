import { AppError } from "../../http/app.error";

export class BusShuttleFactsUnavailableError extends AppError {
  constructor() {
    super("SHUTTLE_FACTS_UNAVAILABLE", "The published shuttle facts are unavailable", 503);
    this.name = "BusShuttleFactsUnavailableError";
  }
}

export class BusShuttleFactsReadError extends Error {
  constructor(subject: string, cause: unknown) {
    super(`The ${subject} term versions could not be read: ${cause instanceof Error ? cause.message : String(cause)}`, { cause });
    this.name = "BusShuttleFactsReadError";
  }
}

export class BusShuttleFactsTermVersionRefusedError extends Error {
  constructor(readonly subject: string, readonly term: unknown, readonly version: unknown, readonly issues: readonly string[]) {
    super(`${subject} term ${JSON.stringify(term)} version ${String(version)} refused: ${issues.join("; ")}`);
    this.name = "BusShuttleFactsTermVersionRefusedError";
  }
}
