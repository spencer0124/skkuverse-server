import type { ScheduleItem } from "../../schedule/notices-schedule.schema";
import type { NoticePlacesWindow } from "./notices-v2-places.wire";

export type PlacesBuilding = NoticePlacesWindow["buildings"][number];
export type PlacesItem = PlacesBuilding["items"][number];

export interface PlacedNotice { notice: PlacesItem["notice"]; items: ScheduleItem[] }

export interface PlacesWindow { from: string; to: string }
