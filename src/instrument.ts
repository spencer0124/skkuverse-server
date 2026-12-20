import * as Sentry from "@sentry/nestjs";
import config from "./infra/config";
import { sentryOptions } from "./infra/sentry-options";

if (config.sentry.enabled) {
  Sentry.init(sentryOptions());
}
