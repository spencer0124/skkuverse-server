import type { ScheduleWindowEntry } from "../../schedule/notices-schedule.types";
import { textOrNull } from "../notices-v2.mapper";
import type { PlacedNoticeRow } from "./notices-v2-places.document";
import { foldSameEvents, orderBuildings, orderItems } from "./notices-v2-places.rules";
import type { PlacedNotice, PlacesBuilding, PlacesItem, PlacesWindow } from "./notices-v2-places.types";
import type { NoticePlacesWindow } from "./notices-v2-places.wire";

export const toPlacesNotice = ({ sourceId, articleNo, title, department }: PlacedNoticeRow): PlacesItem["notice"] => ({ sourceId, articleNo, title, department: textOrNull(department) });

function toBuildingItems(notice: PlacesItem["notice"], { id, title, status, occurrences, places }: ScheduleWindowEntry): Array<{ building: PlacesBuilding["building"]; item: PlacesItem }> {
  const bySkkuId = new Map<number, { building: PlacesBuilding["building"]; places: PlacesItem["places"] }>();
  for (const { place, sheet } of places) {
    if (!sheet) continue;
    const group = bySkkuId.get(sheet.skkuId) ?? { building: { skkuId: sheet.skkuId, name: sheet.name, code: sheet.code, campus: sheet.campus }, places: [] };
    bySkkuId.set(sheet.skkuId, { ...group, places: [...group.places, place] });
  }
  return [...bySkkuId.values()].map(({ building, places: here }) => ({ building, item: { notice, itemId: id, title, status, places: here, occurrences, foldedNotices: [] } }));
}

/** WHY: `entries` holds each of `notices`' entries in the window at the same position, and `notices` come in posting order, so each building's items do for the fold. */
export function toPlacesWindow({ from, to }: PlacesWindow, notices: readonly PlacedNotice[], entries: readonly ScheduleWindowEntry[][]): NoticePlacesWindow {
  const bySkkuId = new Map<number, PlacesBuilding>();
  const listed = notices.flatMap(({ notice }, at) => (entries[at] ?? []).flatMap((entry) => toBuildingItems(notice, entry)));
  for (const { building, item } of listed) bySkkuId.set(building.skkuId, { building, items: [...(bySkkuId.get(building.skkuId)?.items ?? []), item] });
  return { from, to, buildings: orderBuildings([...bySkkuId.values()].map(({ building, items }) => ({ building, items: orderItems(foldSameEvents(items)) }))) };
}
