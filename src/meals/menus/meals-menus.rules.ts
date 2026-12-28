import type { ConspaceCd } from "../../building/building.types";
import { parseCalendarDate, toIsoWeekday } from "../../shared/calendar-date.util";
import { MEAL_CODES, WEEKDAYS } from "./meals-menus.constants";
import type { MealCode, MenuCell, MenuItem, Weekday } from "./meals-menus.document";

export function toMenuId(cafeteriaId: ConspaceCd, date: string, meal: MealCode): string {
  return `${cafeteriaId}:${date}:${meal}`;
}

export function toMenuIds(cafeteriaIds: readonly ConspaceCd[], date: string): string[] {
  return cafeteriaIds.flatMap((cafeteriaId) => MEAL_CODES.map((meal) => toMenuId(cafeteriaId, date, meal)));
}

export function toWeekday(date: string): Weekday {
  const day = parseCalendarDate(date);
  const weekday = day === null ? undefined : WEEKDAYS[toIsoWeekday(day) - 1];
  if (!weekday) throw new Error(`not a calendar date: ${date}`);
  return weekday;
}

export function isServedCell(cell: MenuCell): boolean {
  return cell.parseStatus !== "junk" && cell.parseStatus !== "closed";
}

export function isServedOn(item: MenuItem, weekday: Weekday): boolean {
  return item.days.length === 0 || item.days.includes(weekday);
}

export function isShownCorner(itemCount: number, needsReview: boolean): boolean {
  return itemCount > 0 || needsReview;
}

export function toMealRank(meal: MealCode): number {
  return MEAL_CODES.indexOf(meal);
}
