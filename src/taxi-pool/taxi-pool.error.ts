import { AppError } from "../http/app.error";

export class TaxiPoolPlacesUnavailableError extends AppError {
  constructor() {
    super("TAXI_POOL_PLACES_UNAVAILABLE", "The taxi-pool places are unavailable", 503);
    this.name = "TaxiPoolPlacesUnavailableError";
  }
}

export class TaxiPoolPlacesReadError extends Error {
  constructor(cause: unknown) {
    super(`The taxi-pool-places dataset could not be read: ${cause instanceof Error ? cause.message : String(cause)}`, { cause });
    this.name = "TaxiPoolPlacesReadError";
  }
}
