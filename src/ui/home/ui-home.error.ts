import { AppError } from "../../http/app.error";

export class UiHomeLayoutUnavailableError extends AppError {
  constructor() {
    super("HOME_LAYOUT_UNAVAILABLE", "The home layout is unavailable", 503);
    this.name = "UiHomeLayoutUnavailableError";
  }
}

export class UiHomeLayoutReadError extends Error {
  constructor(cause: unknown) {
    super(`The home layout dataset could not be read: ${cause instanceof Error ? cause.message : String(cause)}`, { cause });
    this.name = "UiHomeLayoutReadError";
  }
}
