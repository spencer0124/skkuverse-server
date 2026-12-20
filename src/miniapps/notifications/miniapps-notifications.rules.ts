import { AppError } from "../../http/app.error";
import { RATE_LIMITED_BODY } from "../../perimeter/perimeter.ports";
import { isRecord } from "../../shared/object.util";
import type { DeliveryError } from "../miniapps.document";

const NOT_SENT_STATUSES: ReadonlySet<number> = new Set([400, 401, 403, 404, 405, 413, 429]);

const statusOf = (err: unknown): unknown => (isRecord(err) ? err.status : undefined);

export function classifyDeliveryFailure(err: unknown): DeliveryError["outcome"] {
  const status = statusOf(err);
  return typeof status === "number" && NOT_SENT_STATUSES.has(status) ? "not_sent" : "unknown";
}

export function toQuotaRefusal(): AppError {
  return new AppError(RATE_LIMITED_BODY.error.code, RATE_LIMITED_BODY.error.message, 429);
}
