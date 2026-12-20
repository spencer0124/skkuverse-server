import type { DirectionsFailure, DirectionsProvider } from "./bus-eta.types";

export class BusEtaDirectionsError extends Error {
  constructor(
    readonly provider: DirectionsProvider,
    readonly kind: DirectionsFailure,
    message: string,
    readonly status?: number,
  ) {
    super(`${provider}: ${message}`);
    this.name = "DirectionsError";
  }

  get retryable(): boolean {
    return this.kind === "timeout" || this.kind === "reset" || (this.kind === "http" && (this.status ?? 0) >= 500);
  }
}

export class BusEtaLaneUnavailableError extends Error {
  constructor() {
    super("The bus-lane-corridor dataset is unavailable: bus-lane runs are estimated by car");
    this.name = "BusEtaLaneUnavailableError";
  }
}
