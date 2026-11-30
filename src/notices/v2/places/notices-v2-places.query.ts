import type { Document } from "mongodb";
import type { PlacedNoticeRow } from "./notices-v2-places.document";

export const PLACED_NOTICE_PROJECTION = { _id: 1, sourceId: 1, articleNo: 1, title: 1, department: 1, dupOf: 1, schedule: 1 } as const satisfies Record<keyof PlacedNoticeRow, 1>;

// CONTRACT(skkuverse-crawler): skkuverse-crawler/docs/notice-schedule/notice-schedule.schema.json stores an item's or a part's places in `places`.
const PLACE_ID_PATHS = ["schedule.items.places.id", "schedule.items.parts.places.id"] as const;

// WHY: sparse, one per path, so the planner serves the filter's `$or` from both with no hint, and a missing one only costs a collection scan.
export const PLACE_ID_INDEXES = PLACE_ID_PATHS.map((path) => ({ key: { [path]: 1 }, options: { sparse: true } }));

// WHY: a notice that stores no place id has nothing on the map; the start-date floor hides what the lists hide.
export function toPlacedNoticeFilter(serviceStartDate: string): Document {
  return { isDeleted: { $ne: true }, date: { $gte: serviceStartDate }, $or: PLACE_ID_PATHS.map((path) => ({ [path]: { $exists: true } })) };
}
