import type { ScheduleDayEntry } from "../../schedule/notices-schedule.types";
import { textOrNull } from "../../notices.mapper";
import type { PlacedNoticeRow } from "./notices-v2-places.document";
import { orderBuildings, orderDayItems } from "./notices-v2-places.rules";
import type { DayBuilding, DayItem, PlacedNotice } from "./notices-v2-places.types";
import type { NoticePlacesDay } from "./notices-v2-places.wire";

export const toDayNotice = ({ sourceId, articleNo, title, department }: PlacedNoticeRow): DayItem["notice"] => ({ sourceId, articleNo, title, department: textOrNull(department) });

function toBuildingItems(notice: DayItem["notice"], { id, title, status, occurrence, places }: ScheduleDayEntry): Array<{ building: DayBuilding["building"]; item: DayItem }> {
  const bySkkuId = new Map<number, { building: DayBuilding["building"]; places: DayItem["places"] }>();
  for (const { place, sheet } of places) {
    if (!sheet) continue;
    const group = bySkkuId.get(sheet.skkuId) ?? { building: { skkuId: sheet.skkuId, name: sheet.name, code: sheet.code, campus: sheet.campus }, places: [] };
    bySkkuId.set(sheet.skkuId, { ...group, places: [...group.places, place] });
  }
  return [...bySkkuId.values()].map(({ building, places: here }) => ({ building, item: { notice, itemId: id, title, status, ...occurrence, places: here } }));
}

/** WHY: `days` holds each of `notices`' entries on the date at the same position. */
export function toPlacesDay(date: string, notices: readonly PlacedNotice[], days: readonly ScheduleDayEntry[][]): NoticePlacesDay {
  const bySkkuId = new Map<number, DayBuilding>();
  const listed = notices.flatMap(({ notice }, at) => (days[at] ?? []).flatMap((entry) => toBuildingItems(notice, entry)));
  for (const { building, item } of listed) bySkkuId.set(building.skkuId, { building, items: [...(bySkkuId.get(building.skkuId)?.items ?? []), item] });
  return { date, buildings: orderBuildings([...bySkkuId.values()].map(({ building, items }) => ({ building, items: orderDayItems(items, date) }))) };
}
