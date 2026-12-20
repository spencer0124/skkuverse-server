import { AppError } from "../http/app.error";

export class CalendarUnavailableError extends AppError {
  constructor() {
    super("CALENDAR_UNAVAILABLE", "The school calendar is unavailable", 503);
    this.name = "CalendarUnavailableError";
  }
}

export class CalendarReadError extends Error {
  constructor(dataset: string, cause: unknown) {
    super(`The ${dataset} dataset could not be read: ${cause instanceof Error ? cause.message : String(cause)}`, { cause });
    this.name = "CalendarReadError";
  }
}
