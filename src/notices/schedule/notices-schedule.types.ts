import type { PlaceSheet } from "../../building/place/display/building-place-display.types";
import type { NoticeScheduleItem, NoticeScheduleItemV2 } from "../notices.wire";

export interface ScheduleWindowPlace { place: NonNullable<NoticeScheduleItemV2["places"]>[number]; sheet: PlaceSheet | null }

/** WHY: a stored item or part that touches a window of days, with every occurrence that touches it, in time order, and every place it stores. */
export interface ScheduleWindowEntry {
  id: string;
  title: string;
  status: NoticeScheduleItem["status"];
  occurrences: NoticeScheduleItem["occurrences"];
  places: ScheduleWindowPlace[];
}
