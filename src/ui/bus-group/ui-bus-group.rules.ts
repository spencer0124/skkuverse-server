import moment from "moment-timezone";
import type { BusGroupVisibility } from "../../bus/config/bus-config.types";
import type { BusGroup } from "../../bus/config/bus-config.wire";
import { KST_TIME_ZONE } from "../../shared/time-zone.constants";

const FIRST_DAY_OPENING_FORMAT = "YYYY-MM-DD HH:mm";

// QUIRK(moment): a strict parse still takes "24:00" as the next midnight, so the parse is compared back to the input.
// WHY: bus parses fromTime at import (bus-config.config.ts), which is the gate; this throw is the second line.
function toFirstDayOpening(from: string, fromTime: string): moment.Moment {
  const written = `${from} ${fromTime}`;
  const opensAt = moment.tz(written, FIRST_DAY_OPENING_FORMAT, true, KST_TIME_ZONE);
  if (opensAt.isValid() && opensAt.format(FIRST_DAY_OPENING_FORMAT) === written) return opensAt;
  throw new Error(`bus group fromTime "${fromTime}" on ${from} is not a KST time from 00:00 to 23:59`);
}

// WHY: a date range covers its first and last day whole, in KST, whatever zone the host runs in;
// `fromTime` (KST) opens it later on the first day.
export function isBusGroupVisible(visibility: BusGroupVisibility, now: Date): boolean {
  if (visibility.type === "always") return true;
  const from = visibility.fromTime
    ? toFirstDayOpening(visibility.from, visibility.fromTime)
    : moment.tz(visibility.from, "YYYY-MM-DD", KST_TIME_ZONE).startOf("day");
  const until = moment.tz(visibility.until, "YYYY-MM-DD", KST_TIME_ZONE).endOf("day");
  return moment(now).isBetween(from, until, null, "[]");
}

type BusGroupScreen = Pick<BusGroup, "screen">;

export function toBusGroupServiceIds(groups: readonly BusGroupScreen[]): string[] {
  return groups.flatMap(({ screen }) => ("services" in screen ? screen.services.map(({ serviceId }) => serviceId) : []));
}

// WHY: a card stands for its group, which has ended once its screen lists services and every one has (ADR 0015, D9);
// a realtime group lists none.
export function withoutEndedBusGroups<T extends BusGroupScreen>(groups: readonly T[], endedServiceIds: ReadonlySet<string>): T[] {
  return groups.filter((group) => {
    const serviceIds = toBusGroupServiceIds([group]);
    return serviceIds.length === 0 || serviceIds.some((serviceId) => !endedServiceIds.has(serviceId));
  });
}

// WHY: a card stands for its group, which shows a term the school has not posted once its screen lists services and
// every one does; a realtime group lists none.
export function toNotPostedBusGroupIds(groups: readonly (BusGroupScreen & Pick<BusGroup, "id">)[], notPostedServiceIds: ReadonlySet<string>): string[] {
  return groups.filter((group) => {
    const serviceIds = toBusGroupServiceIds([group]);
    return serviceIds.length > 0 && serviceIds.every((serviceId) => notPostedServiceIds.has(serviceId));
  }).map(({ id }) => id);
}
