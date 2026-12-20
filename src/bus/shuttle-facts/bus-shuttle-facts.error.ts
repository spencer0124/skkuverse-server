import { AppError } from "../../http/app.error";

// WHY: an answer, not a fault: before any read of the term versions succeeds, a timetable would serve runs that may not operate.
export class BusShuttleFactsUnavailableError extends AppError {
  constructor() {
    super("SHUTTLE_FACTS_UNAVAILABLE", "The published shuttle facts are unavailable", 503);
    this.name = "BusShuttleFactsUnavailableError";
  }
}

// WHY: only a failed read answers 503; any other error is a fault in this code and reaches the filter as a 500.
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
