import type { ScheduleItem } from "../../schedule/notices-schedule.schema";
import type { NoticePlacesDay } from "./notices-v2-places.wire";

export type DayBuilding = NoticePlacesDay["buildings"][number];
export type DayItem = DayBuilding["items"][number];

/** WHY: a notice the day map can show: the fields an item names it by and its parsed schedule, kept until the next read. */
export interface PlacedNotice { notice: DayItem["notice"]; items: ScheduleItem[] }
