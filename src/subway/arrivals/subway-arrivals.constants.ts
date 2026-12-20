import type { Call } from "../../shared/call.wire";
import type { StoredTrainArrival } from "../subway.document";

export const ARRIVALS_CACHE_CONTROL = "private, max-age=5";
export const CALL_BASIS_BY_SOURCE: Readonly<Record<StoredTrainArrival["source"], Call["basis"]>> = { live: "provider", estimated: "estimate", scheduled: "timetable" };
