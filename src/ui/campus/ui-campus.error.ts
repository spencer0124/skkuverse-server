import { AppError } from "../../http/app.error";

export class UiCampusBannersUnavailableError extends AppError {
  constructor() {
    super("CAMPUS_BANNERS_UNAVAILABLE", "The campus banners are unavailable", 503);
    this.name = "UiCampusBannersUnavailableError";
  }
}

export class UiCampusBannersReadError extends Error {
  constructor(cause: unknown) {
    super(`The campus banners dataset could not be read: ${cause instanceof Error ? cause.message : String(cause)}`, { cause });
    this.name = "UiCampusBannersReadError";
  }
}
