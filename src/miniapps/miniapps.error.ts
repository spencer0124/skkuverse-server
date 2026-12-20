import { AppError } from "../http/app.error";

export class MiniappsRegistryUnavailableError extends AppError {
  constructor() {
    super("MINIAPP_REGISTRY_UNAVAILABLE", "The mini app registry is unavailable", 503);
    this.name = "MiniappsRegistryUnavailableError";
  }
}

export class MiniappsRegistryReadError extends Error {
  constructor(cause: unknown) {
    super(`The mini app registry dataset could not be read: ${cause instanceof Error ? cause.message : String(cause)}`, { cause });
    this.name = "MiniappsRegistryReadError";
  }
}
