import { AppError } from "../../http/app.error";

export class SubwayStationCoordsUnavailableError extends AppError {
  constructor() {
    super("SUBWAY_STATION_COORDS_UNAVAILABLE", "The subway station coords are unavailable", 503);
    this.name = "SubwayStationCoordsUnavailableError";
  }
}

export class SubwayStationCoordsReadError extends Error {
  constructor(cause: unknown) {
    super(`The subway-station-coords dataset could not be read: ${cause instanceof Error ? cause.message : String(cause)}`, { cause });
    this.name = "SubwayStationCoordsReadError";
  }
}
