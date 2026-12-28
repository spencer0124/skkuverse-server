import { isCalendarDate } from "./calendar-date.rules";
import { addCalendarDays, addCalendarYears, countWeekdays, parseCalendarDate, toCalendarDate, toDayNumber, toIsoWeekday, toLastWeekday, toMonday, toWeekdayIndex } from "./calendar-date.util";
import type { CalendarDate } from "./brand.types";

const calendarDay = (text: string): CalendarDate => {
  if (!isCalendarDate(text)) throw new Error(`not a calendar date: ${text}`);
  return text;
};

describe("parseCalendarDate", () => {
  it.each([
    ["2026-12-21", "2026-12-21"],
    ["2028-02-29", "2028-02-29"],
    ["2027-02-29", null],
    ["2026-12-1", null],
    ["2026-12-21 09:00", null],
    ["Invalid date", null],
    ["", null],
  ])("reads %j as %j", (text, expected) => {
    expect(parseCalendarDate(text)).toBe(expected);
  });
});

describe("addCalendarDays", () => {
  it.each([
    ["2026-11-30", 1, "2026-12-01"],
    ["2026-12-31", 1, "2027-01-01"],
    ["2028-02-28", 1, "2028-02-29"],
    ["2026-10-20", -14, "2026-10-06"],
    ["2026-03-02", 111, "2026-06-21"],
    ["2026-10-20", 0, "2026-10-20"],
  ])("moves %s by %d days to %s", (from, days, expected) => {
    expect(addCalendarDays(calendarDay(from), days)).toBe(expected);
  });

  it("refuses to leave the four-digit years", () => {
    expect(() => addCalendarDays(calendarDay("9999-12-31"), 1)).toThrow(RangeError);
  });
});

describe("addCalendarYears", () => {
  it.each([
    ["2026-03-10", -1, "2025-03-10"],
    ["2026-03-10", 1, "2027-03-10"],
    ["2028-02-29", -1, "2027-02-28"],
    ["2028-02-29", 1, "2029-02-28"],
    ["2028-02-29", 4, "2032-02-29"],
    ["2027-02-28", 1, "2028-02-28"],
  ])("moves %s by %d years to %s", (from, years, expected) => {
    expect(addCalendarYears(calendarDay(from), years)).toBe(expected);
  });
});

describe("toMonday", () => {
  it.each([
    ["2026-10-19", "2026-10-19"],
    ["2026-10-20", "2026-10-19"],
    ["2026-10-25", "2026-10-19"],
    ["2026-10-26", "2026-10-26"],
    ["2027-01-01", "2026-12-28"],
    ["1969-12-28", "1969-12-22"],
  ])("answers for %s the Monday %s", (from, monday) => {
    expect(toMonday(calendarDay(from))).toBe(monday);
  });
});

describe("toIsoWeekday", () => {
  it.each([
    ["2026-10-19", 1],
    ["2026-10-23", 5],
    ["2026-10-24", 6],
    ["2026-10-25", 7],
    ["1969-12-28", 7],
  ])("numbers %s as %d, Monday being 1", (from, weekday) => {
    expect(toIsoWeekday(calendarDay(from))).toBe(weekday);
  });
});

describe("toDayNumber", () => {
  it.each([
    ["1970-01-01", 0],
    ["1970-01-02", 1],
    ["2026-11-27", 20_784],
  ])("numbers %s as day %d", (date, dayNumber) => {
    expect(toDayNumber(date)).toBe(dayNumber);
  });
});

describe("toCalendarDate", () => {
  it.each([
    ["2026-11-30", 1, "2026-12-01"],
    ["2026-12-31", 1, "2027-01-01"],
    ["2028-02-28", 1, "2028-02-29"],
    ["2027-02-28", 1, "2027-03-01"],
    ["2026-11-01", -1, "2026-10-31"],
  ])("writes %s moved by %d days as %s", (date, days, expected) => {
    expect(toCalendarDate(toDayNumber(date) + days)).toBe(expected);
  });

  it.each(["UTC", "Asia/Seoul", "America/Los_Angeles", "Pacific/Kiritimati"])("gives the same day and number when the host zone is %s", (zone) => {
    const hostZone = process.env.TZ;
    let results: [number, string];

    try {
      process.env.TZ = zone;
      results = [toDayNumber("2026-11-27"), toCalendarDate(20_784)];
    } finally {
      process.env.TZ = hostZone;
    }

    expect(results).toEqual([20_784, "2026-11-27"]);
  });
});

describe("toWeekdayIndex", () => {
  it.each([
    ["1970-01-01", 3],
    ["2026-11-30", 0],
    ["2026-12-06", 6],
    ["1969-12-29", 0],
    ["1969-12-28", 6],
  ])("puts %s on weekday %d", (date, weekday) => {
    expect(toWeekdayIndex(toDayNumber(date))).toBe(weekday);
  });
});

describe("countWeekdays", () => {
  const MONDAY = 0;
  const WEDNESDAY = 2;

  it.each([
    ["2026-11-30", "2026-12-06", [MONDAY], 1],
    ["2026-12-01", "2026-12-06", [MONDAY], 0],
    ["2026-12-01", "2026-12-07", [MONDAY], 1],
    ["2026-11-30", "2026-12-13", [MONDAY, WEDNESDAY], 4],
    ["2026-12-02", "2026-12-08", [MONDAY, WEDNESDAY], 2],
    ["2026-12-07", "2026-12-06", [MONDAY], 0],
    ["2026-11-02", "2099-12-31", [0, 1, 2, 3, 4, 5, 6], 26_723],
  ])("counts the days from %s through %s on weekdays %j as %d", (firstDate, lastDate, weekdays, count) => {
    expect(countWeekdays(toDayNumber(firstDate), toDayNumber(lastDate), new Set(weekdays))).toBe(count);
  });
});

describe("toLastWeekday", () => {
  it.each([
    ["2026-12-02", [2], "2026-12-02"],
    ["2026-12-03", [2], "2026-12-02"],
    ["2026-12-01", [2], "2026-11-25"],
    ["2026-12-06", [0, 4], "2026-12-04"],
    ["2026-12-07", [0, 4], "2026-12-07"],
  ])("finds the last day on or before %s on weekdays %j: %s", (date, weekdays, expected) => {
    expect(toCalendarDate(toLastWeekday(toDayNumber(date), new Set(weekdays)))).toBe(expected);
  });
});

describe("calendar arithmetic on a host in another zone", () => {
  it.each(["UTC", "Asia/Seoul", "America/Los_Angeles", "Pacific/Kiritimati"])("answers the same when the host zone is %s", (zone) => {
    const hostZone = process.env.TZ;
    let results: Array<string | number>;

    try {
      process.env.TZ = zone;
      const day = calendarDay("2028-02-29");
      results = [addCalendarDays(day, 1), addCalendarYears(day, 1), toMonday(day), toIsoWeekday(day)];
    } finally {
      process.env.TZ = hostZone;
    }

    expect(results).toEqual(["2028-03-01", "2029-02-28", "2028-02-28", 2]);
  });
});
