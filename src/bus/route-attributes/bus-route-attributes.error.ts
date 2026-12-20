import { AppError } from "../../http/app.error";

export class BusRouteAttributesUnavailableError extends AppError {
  constructor() {
    super("JONGRO_ROUTE_ATTRIBUTES_UNAVAILABLE", "The Jongro route attributes are unavailable", 503);
    this.name = "BusRouteAttributesUnavailableError";
  }
}

export class BusRouteAttributesReadError extends Error {
  constructor(cause: unknown) {
    super(`The jongro-route-attributes dataset could not be read: ${cause instanceof Error ? cause.message : String(cause)}`, { cause });
    this.name = "BusRouteAttributesReadError";
  }
}
