export const LOG_TITLE_CHARS = 80;

export const REUSED_IDEMPOTENCY_KEY_MESSAGE = "Idempotency-Key was already used for a different notification; send this one with a new key";

export const SIGNED_SEND_NEEDS_IDEMPOTENCY_KEY_MESSAGE = "a signed send needs an Idempotency-Key";

export const NO_RECORDED_OUTCOME_ERROR =
  "the first send with this Idempotency-Key has no recorded outcome yet; check the Cloud Function log for this notificationId";

export const RAW_BODY_ROUTE_PATHS: readonly string[] = [
  "/miniapps/:id/notifications",
];
