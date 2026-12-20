import { AppError } from "../../http/app.error";

export class UiTransitLayoutUnavailableError extends AppError {
  constructor() {
    super("TRANSIT_LAYOUT_UNAVAILABLE", "The transit layout is unavailable", 503);
    this.name = "UiTransitLayoutUnavailableError";
  }
}

export class UiTransitLayoutReadError extends Error {
  constructor(cause: unknown) {
    super(`The transit layout dataset could not be read: ${cause instanceof Error ? cause.message : String(cause)}`, { cause });
    this.name = "UiTransitLayoutReadError";
  }
}
