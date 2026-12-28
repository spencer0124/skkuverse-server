import type { BusGroupVisibility } from "../../bus/config/bus-config.types";
import type { BusGroup } from "../../bus/config/bus-config.wire";
import { formatKstStamp, toKstDateTime, toKstDayBounds } from "../../shared/kst-date.util";

const FIRST_DAY_OPENING_FORMAT = "YYYY-MM-DD HH:mm";

// the read takes "24:00" as the next midnight and "11:5" as 11:05, so the instant is compared back to the input.
function toFirstDayOpening(from: string, fromTime: string): Date {
  const opensAt = toKstDateTime(from, fromTime);
  if (formatKstStamp(opensAt, FIRST_DAY_OPENING_FORMAT) === `${from} ${fromTime}`) return opensAt;
  throw new Error(`bus group fromTime "${fromTime}" on ${from} is not a KST time from 00:00 to 23:59`);
}

export function isBusGroupVisible(visibility: BusGroupVisibility, now: Date): boolean {
  if (visibility.type === "always") return true;
  const opensAt = visibility.fromTime ? toFirstDayOpening(visibility.from, visibility.fromTime) : toKstDayBounds(visibility.from).startsAt;
  return now >= opensAt && now < toKstDayBounds(visibility.until).endsAt;
}

type BusGroupScreen = Pick<BusGroup, "screen">;

export function toBusGroupServiceIds(groups: readonly BusGroupScreen[]): string[] {
  return groups.flatMap(({ screen }) => ("services" in screen ? screen.services.map(({ serviceId }) => serviceId) : []));
}

export function withoutEndedBusGroups<T extends BusGroupScreen>(groups: readonly T[], endedServiceIds: ReadonlySet<string>): T[] {
  return groups.filter((group) => {
    const serviceIds = toBusGroupServiceIds([group]);
    return serviceIds.length === 0 || serviceIds.some((serviceId) => !endedServiceIds.has(serviceId));
  });
}

export function toNotPostedBusGroupIds(groups: readonly (BusGroupScreen & Pick<BusGroup, "id">)[], notPostedServiceIds: ReadonlySet<string>): string[] {
  return groups.filter((group) => {
    const serviceIds = toBusGroupServiceIds([group]);
    return serviceIds.length > 0 && serviceIds.every((serviceId) => notPostedServiceIds.has(serviceId));
  }).map(({ id }) => id);
}
