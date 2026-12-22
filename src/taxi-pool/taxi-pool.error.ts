import { AppError } from "../http/app.error";

export class TaxiPoolDepartureSpotsUnavailableError extends AppError {
  constructor() {
    super("TAXI_POOL_DEPARTURE_SPOTS_UNAVAILABLE", "The taxi-pool departure spots are unavailable", 503);
    this.name = "TaxiPoolDepartureSpotsUnavailableError";
  }
}

export class TaxiPoolDepartureSpotsReadError extends Error {
  constructor(cause: unknown) {
    super(`The taxi-pool-departure-spots dataset could not be read: ${cause instanceof Error ? cause.message : String(cause)}`, { cause });
    this.name = "TaxiPoolDepartureSpotsReadError";
  }
}
