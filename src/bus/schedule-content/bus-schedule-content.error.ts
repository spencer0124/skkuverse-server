import { AppError } from "../../http/app.error";

export class BusScheduleContentUnavailableError extends AppError {
  constructor() {
    super("BUS_SCHEDULE_UNAVAILABLE", "The shuttle schedules are unavailable", 503);
    this.name = "BusScheduleContentUnavailableError";
  }
}

export class BusScheduleContentReadError extends Error {
  constructor(dataset: string, cause: unknown) {
    super(`The ${dataset} dataset could not be read: ${cause instanceof Error ? cause.message : String(cause)}`, { cause });
    this.name = "BusScheduleContentReadError";
  }
}
