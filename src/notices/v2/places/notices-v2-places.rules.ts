import { toCalendarDate, toDayNumber } from "../../../shared/calendar-date.util";
import type { NoticeDoc } from "../../notices.document";
import { clusterKeyOf } from "../../notices.rules";
import { MAX_WINDOW_DAYS } from "./notices-v2-places.constants";
import type { PlacesBuilding, PlacesItem, PlacesWindow } from "./notices-v2-places.types";

const DAY_MINUTES = 1440;
const toMinuteOfDay = (time: string): number => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
const byText = (left: string, right: string): number => Number(left > right) - Number(left < right);

// SEE: docs/decisions/0005-notice-dispatch-content-group.md: every copy's `dupOf` names the earliest copy, which has the smallest `_id`.
export function selectEarliestCopies<T extends Pick<NoticeDoc, "_id" | "dupOf">>(rows: readonly T[]): T[] {
  const earliest = new Map<string, T>();
  for (const row of rows) {
    const kept = earliest.get(clusterKeyOf(row));
    if (!kept || row._id.toHexString() < kept._id.toHexString()) earliest.set(clusterKeyOf(row), row);
  }
  return [...earliest.values()];
}

export const toDefaultWindow = (today: string): PlacesWindow => ({ from: today, to: toCalendarDate(toDayNumber(today) + MAX_WINDOW_DAYS - 1) });

// WHY: an item sorts on its first occurrence's start, a day with no time at its first minute; a deadline alone on its end, a day with no time at its last.
function toStartMinute({ occurrences: [first] }: PlacesItem): number {
  const point = first?.start ?? first?.end;
  if (!point) return Number.POSITIVE_INFINITY;
  const untimedMinute = first?.start ? 0 : DAY_MINUTES - 1;
  return toDayNumber(point.date) * DAY_MINUTES + (point.time ? toMinuteOfDay(point.time) : untimedMinute);
}

export function orderItems(items: readonly PlacesItem[]): PlacesItem[] {
  return items
    .map((item) => ({ item, minute: toStartMinute(item) }))
    .sort((a, b) => a.minute - b.minute || byText(a.item.notice.sourceId, b.item.notice.sourceId) || a.item.notice.articleNo - b.item.notice.articleNo || byText(a.item.itemId, b.item.itemId))
    .map(({ item }) => item);
}

export function orderBuildings(buildings: readonly PlacesBuilding[]): PlacesBuilding[] {
  return [...buildings].sort((a, b) => b.items.length - a.items.length || byText(a.building.name, b.building.name) || a.building.skkuId - b.building.skkuId);
}
