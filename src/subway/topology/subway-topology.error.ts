import { AppError } from "../../http/app.error";

export class SubwayTopologyUnavailableError extends AppError {
  constructor() {
    super("SUBWAY_TOPOLOGY_UNAVAILABLE", "The subway topology is unavailable", 503);
    this.name = "SubwayTopologyUnavailableError";
  }
}

export class SubwayTopologyReadError extends Error {
  constructor(cause: unknown) {
    super(`The subway-topology dataset could not be read: ${cause instanceof Error ? cause.message : String(cause)}`, { cause });
    this.name = "SubwayTopologyReadError";
  }
}
