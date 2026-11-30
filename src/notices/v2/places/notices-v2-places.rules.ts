import type { NoticeDoc } from "../../notices.document";
import { clusterKeyOf } from "../../notices.rules";
import type { DayBuilding, DayItem } from "./notices-v2-places.types";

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

// WHY: an entry that began before the day, or on it with no time, fills the day and leads; a deadline alone sits at its end.
function toDayMinute({ start, end }: Pick<DayItem, "start" | "end">, date: string): number {
  if (start) return start.date === date && start.time ? toMinuteOfDay(start.time) : 0;
  return end?.date === date && end.time ? toMinuteOfDay(end.time) : DAY_MINUTES;
}

export function orderDayItems(items: readonly DayItem[], date: string): DayItem[] {
  return items
    .map((item) => ({ item, minute: toDayMinute(item, date) }))
    .sort((a, b) => a.minute - b.minute || byText(a.item.notice.sourceId, b.item.notice.sourceId) || a.item.notice.articleNo - b.item.notice.articleNo || byText(a.item.itemId, b.item.itemId))
    .map(({ item }) => item);
}

export function orderBuildings(buildings: readonly DayBuilding[]): DayBuilding[] {
  return [...buildings].sort((a, b) => b.items.length - a.items.length || byText(a.building.name, b.building.name) || a.building.skkuId - b.building.skkuId);
}
