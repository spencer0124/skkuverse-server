import { AppError } from "../http/app.error";

export class GamesRegistryUnavailableError extends AppError {
  constructor() {
    super("GAME_REGISTRY_UNAVAILABLE", "The game registry is unavailable", 503);
    this.name = "GamesRegistryUnavailableError";
  }
}

export class GamesRegistryReadError extends Error {
  constructor(cause: unknown) {
    super(`The games dataset could not be read: ${cause instanceof Error ? cause.message : String(cause)}`, { cause });
    this.name = "GamesRegistryReadError";
  }
}
