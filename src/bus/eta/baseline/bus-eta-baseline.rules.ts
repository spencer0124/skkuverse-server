import { toKstDayStart } from "../../../shared/kst-date.util";

const REFRESH_HOUR = 4;
const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

export function refreshCutoff(now: Date): Date {
  const todayCutoff = new Date(toKstDayStart(now).getTime() + REFRESH_HOUR * HOUR_MS);
  return todayCutoff > now ? new Date(todayCutoff.getTime() - DAY_MS) : todayCutoff;
}
