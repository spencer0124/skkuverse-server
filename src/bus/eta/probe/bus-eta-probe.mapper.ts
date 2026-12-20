import type { BusLaneSpanDoc } from "./bus-eta-probe.document";
import type { LaneSpan } from "./bus-eta-probe.types";

const SPAN_LIFE_MS = 90 * 24 * 60 * 60_000;

export function spanDoc(span: LaneSpan): BusLaneSpanDoc {
  return {
    _id: `${span.routeId}|${span.vehId}|${span.fromAt.toISOString()}|${span.toAt.toISOString()}`,
    ...span,
    expiresAt: new Date(span.toAt.getTime() + SPAN_LIFE_MS),
  };
}
