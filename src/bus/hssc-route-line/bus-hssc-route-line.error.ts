import { AppError } from "../../http/app.error";

export class BusHsscRouteLineUnavailableError extends AppError {
  constructor() {
    super("HSSC_ROUTE_LINE_UNAVAILABLE", "The HSSC route line is unavailable", 503);
    this.name = "BusHsscRouteLineUnavailableError";
  }
}

export class BusHsscRouteLineReadError extends Error {
  constructor(cause: unknown) {
    super(`The hssc-route-line dataset could not be read: ${cause instanceof Error ? cause.message : String(cause)}`, { cause });
    this.name = "BusHsscRouteLineReadError";
  }
}
