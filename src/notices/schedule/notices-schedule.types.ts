import type { PlaceSheet } from "../../building/place/display/building-place-display.types";
import type { NoticeScheduleItem, NoticeScheduleItemV2 } from "../notices.wire";

export interface ScheduleDayPlace { place: NonNullable<NoticeScheduleItemV2["places"]>[number]; sheet: PlaceSheet | null }

/** WHY: a stored item or part that touches one day, with the first of its occurrences there and every place it stores. */
export interface ScheduleDayEntry {
  id: string;
  title: string;
  status: NoticeScheduleItem["status"];
  occurrence: NoticeScheduleItem["occurrences"][number];
  places: ScheduleDayPlace[];
}
