import * as Sentry from "@sentry/nestjs";
import config from "./config";
import { LOGGED_REQUEST_HEADERS } from "./log-redact";
import { flattenLogAttributes, scrubBreadcrumb, scrubEvent } from "./sentry-scrub";

export function sentryOptions(): Sentry.NodeOptions {
  return {
    dsn: config.sentry.dsn,
    environment: config.sentry.environment,
    release: config.sentry.release,
    // Sentry v11 collects nearly everything by default. Collect only what the log does: no
    // cookies, bodies, user fields or stack-frame locals, which can hold a token or a service key.
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: { request: { allow: [...LOGGED_REQUEST_HEADERS] }, response: false },
      httpBodies: [],
      urlQueryParams: true,
      databaseQueryData: false,
      queues: false,
      stackFrameVariables: false,
    },
    integrations: [
      Sentry.pinoIntegration({
        log: { levels: [] },
        error: { levels: [] },
      }),
    ],
    // data.go.kr's gateway answers 400 INVALID_REQUEST_PARAMETER_ERROR to a request whose header
    // holds `environment=`, as Sentry's `baggage` does.
    tracePropagationTargets: [],
    initialScope: { tags: { role: config.role(), perimeter_overlay: config.perimeter.overlayBuild } },
    beforeSend: scrubEvent,
    beforeBreadcrumb: scrubBreadcrumb,
    beforeSendLog: flattenLogAttributes,
  };
}
