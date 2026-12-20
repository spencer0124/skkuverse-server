import { AppError } from "../../http/app.error";

export class SubwayTimetablesUnavailableError extends AppError {
  constructor(readonly keys: readonly string[]) {
    super("SUBWAY_TIMETABLES_UNAVAILABLE", `The subway timetables are unavailable: ${keys.join(", ")}`, 503);
    this.name = "SubwayTimetablesUnavailableError";
  }
}

export class SubwayTimetablesReadError extends Error {
  constructor(cause: unknown) {
    super(`The subway-timetables dataset could not be read: ${cause instanceof Error ? cause.message : String(cause)}`, { cause });
    this.name = "SubwayTimetablesReadError";
  }
}
