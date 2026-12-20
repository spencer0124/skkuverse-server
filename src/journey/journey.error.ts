import { AppError } from "../http/app.error";

export class JourneyRoutesUnavailableError extends AppError {
  constructor() {
    super("JOURNEY_ROUTES_UNAVAILABLE", "The journey routes are unavailable", 503);
    this.name = "JourneyRoutesUnavailableError";
  }
}

export class JourneyRoutesReadError extends Error {
  constructor(cause: unknown) {
    super(`The journey-routes dataset could not be read: ${cause instanceof Error ? cause.message : String(cause)}`, { cause });
    this.name = "JourneyRoutesReadError";
  }
}
