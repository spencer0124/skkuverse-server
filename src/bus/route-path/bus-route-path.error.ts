import { AppError } from "../../http/app.error";

export class BusRoutePathUnavailableError extends AppError {
  constructor() {
    super("JONGRO_ROUTE_PATHS_UNAVAILABLE", "The Jongno route lines are unavailable", 503);
    this.name = "BusRoutePathUnavailableError";
  }
}
