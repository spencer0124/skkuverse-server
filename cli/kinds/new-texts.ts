import { isCalendarDate } from "../../src/shared/calendar-date.rules";
import { isBlank } from "../output/visible";
import type { Json, Problem } from "./kind";
import { type FoundText, textsIn } from "./pictures";

const DAY = /^(\d{4}-\d{2}-\d{2})(?:T|$)/;

function problemOf(text: string): string | null {
  if (isBlank(text)) return "is blank: nobody would see anything here; write it, or leave the field out if it may be";
  const day = DAY.exec(text)?.[1];
  return day === undefined || isCalendarDate(day) ? null : `${day} is no day of the calendar, and would be read as a later one`;
}

function addedTexts(before: Json | null, after: Json | null): FoundText[] {
  const left = textsIn(before).map(({ text }) => text);
  return textsIn(after).filter(({ text }) => {
    const at = left.indexOf(text);
    if (at !== -1) left.splice(at, 1);
    return at === -1;
  });
}

/** For every kind: the server's schemas let both through, and must go on reading what is stored already. */
export const newTextProblems = (before: Json | null, after: Json | null): Problem[] =>
  addedTexts(before, after).flatMap(({ path, text }) => {
    const message = problemOf(text);
    return message === null ? [] : [{ path, message }];
  });
