import type { Document } from "mongodb";
import type { PlacedNoticeRow } from "./notices-v2-places.document";

export const PLACED_NOTICE_PROJECTION = { _id: 1, sourceId: 1, articleNo: 1, title: 1, department: 1, dupOf: 1, schedule: 1 } as const satisfies Record<keyof PlacedNoticeRow, 1>;

const PLACE_ID_PATHS = ["schedule.items.places.id", "schedule.items.parts.places.id"] as const;

export const PLACE_ID_INDEXES = PLACE_ID_PATHS.map((path) => ({ key: { [path]: 1 }, options: { sparse: true } }));

export function toPlacedNoticeFilter(serviceStartDate: string): Document {
  return { isDeleted: { $ne: true }, date: { $gte: serviceStartDate }, $or: PLACE_ID_PATHS.map((path) => ({ [path]: { $exists: true } })) };
}
