import type { MEAL_CODES, PARSE_STATUSES, WEEKDAYS } from "./meals-menus.constants";

export type MealCode = (typeof MEAL_CODES)[number];
export type ParseStatus = (typeof PARSE_STATUSES)[number];
export type Weekday = (typeof WEEKDAYS)[number];

export interface MenuOption {
  name: string;
  extraKrw: number | null;
}

export interface MenuItem {
  name: string;
  priceKrw: number | null;
  kind: "single" | "set";
  dishes: string[];
  quantity: string | null;
  options: MenuOption[];
  tags: string[];
  days: Weekday[];
}

export interface MenuCell {
  name: string;
  floor: string | null;
  items: MenuItem[];
  rawText: string;
  likes: number | null;
  imageUrl: string | null;
  isFixedMenu: boolean;
  parseStatus: ParseStatus;
  needsReview: boolean;
}

export interface MenuDoc {
  _id: string;
  cafeteriaId: string;
  date: string;
  meal: MealCode;
  cells: MenuCell[];
}
