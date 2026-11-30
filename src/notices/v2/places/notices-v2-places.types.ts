import type { ScheduleItem } from "../../schedule/notices-schedule.schema";
import type { NoticePlacesWindow } from "./notices-v2-places.wire";

export type PlacesBuilding = NoticePlacesWindow["buildings"][number];
export type PlacesItem = PlacesBuilding["items"][number];

/** WHY: a notice the map can show: the fields an item names it by and its parsed schedule, kept until the next read. */
export interface PlacedNotice { notice: PlacesItem["notice"]; items: ScheduleItem[] }

/** WHY: the days `from` through `to`, both included. */
export interface PlacesWindow { from: string; to: string }
