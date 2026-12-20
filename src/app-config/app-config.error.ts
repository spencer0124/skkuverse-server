import { AppError } from "../http/app.error";

export class AppConfigPlatformGatesUnavailableError extends AppError {
  constructor() {
    super("APP_PLATFORM_GATES_UNAVAILABLE", "The app platform gates are unavailable", 503);
    this.name = "AppConfigPlatformGatesUnavailableError";
  }
}

export class AppConfigPlatformGatesReadError extends Error {
  constructor(cause: unknown) {
    super(`The app-platform-gates dataset could not be read: ${cause instanceof Error ? cause.message : String(cause)}`, { cause });
    this.name = "AppConfigPlatformGatesReadError";
  }
}
