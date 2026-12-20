import { AppError } from "../../http/app.error";
import { OBSERVATIONS_TO_APPLY } from "./bus-registry.constants";

export class BusRegistryMissingError extends AppError {
  constructor(readonly routeId: string) {
    super("JONGRO_REGISTRY_UNAVAILABLE", `The station registry of ${routeId} is unavailable`, 503);
    this.name = "BusRegistryMissingError";
  }
}

export class BusRegistryBootstrappingError extends Error {
  constructor(
    readonly routeId: string,
    readonly observationCount: number,
  ) {
    super(`The station registry of ${routeId} is missing; bootstrapping it from TOPIS (${observationCount} of ${OBSERVATIONS_TO_APPLY} identical observations)`);
    this.name = "BusRegistryBootstrappingError";
  }
}
