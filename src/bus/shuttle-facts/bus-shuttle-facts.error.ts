import { AppError } from "../../http/app.error";

// WHY: an answer, not a fault: before any read of the revisions succeeds, a timetable would serve runs that may not operate.
export class BusShuttleFactsUnavailableError extends AppError {
  constructor() {
    super("SHUTTLE_FACTS_UNAVAILABLE", "The published shuttle facts are unavailable", 503);
    this.name = "BusShuttleFactsUnavailableError";
  }
}

// WHY: only a failed read answers 503; any other error is a fault in this code and reaches the filter as a 500.
export class BusShuttleFactsReadError extends Error {
  constructor(subject: string, cause: unknown) {
    super(`The ${subject} revisions could not be read: ${cause instanceof Error ? cause.message : String(cause)}`, { cause });
    this.name = "BusShuttleFactsReadError";
  }
}

export class BusShuttleFactsRevisionRefusedError extends Error {
  constructor(readonly subject: string, readonly revision: unknown, readonly issues: readonly string[]) {
    super(`${subject} revision ${String(revision)} refused, an older revision serves: ${issues.join("; ")}`);
    this.name = "BusShuttleFactsRevisionRefusedError";
  }
}
