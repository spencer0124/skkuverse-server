import { AppError } from "../../http/app.error";

export class BusStopsUnavailableError extends AppError {
  constructor() {
    super("BUS_STOPS_UNAVAILABLE", "The bus stops are unavailable", 503);
    this.name = "BusStopsUnavailableError";
  }
}

export class BusStopsReadError extends Error {
  constructor(cause: unknown) {
    super(`The bus-stops dataset could not be read: ${cause instanceof Error ? cause.message : String(cause)}`, { cause });
    this.name = "BusStopsReadError";
  }
}
