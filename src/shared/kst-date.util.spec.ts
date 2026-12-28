import { formatKstStamp, isKstWeekend, parseKstStamp, parseKstStampLeniently, toKstDate, toKstDateTime, toKstDayBounds, toKstDayStart, toKstInstant, toKstTimeOfDay, withKstOffset } from "./kst-date.util";

describe("isKstWeekend", () => {
  it.each([
    ["2026-10-23T14:59:59Z", "Friday 23:59:59 KST", false],
    ["2026-10-23T15:00:00Z", "Saturday 00:00 KST, still Friday in UTC", true],
    ["2026-10-25T14:59:59Z", "Sunday 23:59:59 KST", true],
    ["2026-10-25T15:00:00Z", "Monday 00:00 KST, still Sunday in UTC", false],
    ["2026-10-09T16:30:00Z", "Saturday 01:30 KST, still Friday in UTC", true],
    ["2026-10-07T16:30:00Z", "Thursday 01:30 KST", false],
  ])("%s (%s) → %s", (instant, _when, isWeekend) => {
    expect(isKstWeekend(new Date(instant))).toBe(isWeekend);
  });
});

describe("toKstDate", () => {
  it.each([
    ["2026-10-19T14:59:59Z", "2026-10-19"],
    ["2026-10-19T15:00:00Z", "2026-10-20"],
    ["2026-10-19T16:30:00Z", "2026-10-20"],
  ])("%s is %s in KST", (instant, expected) => {
    expect(toKstDate(new Date(instant))).toBe(expected);
  });
});

describe("toKstInstant", () => {
  it.each([
    ["2026-10-19T16:30:00Z", "2026-10-20T01:30:00+09:00"],
    ["2026-10-18T09:07:45.400Z", "2026-10-18T18:07:45+09:00"],
  ])("%s reads %s", (instant, expected) => {
    const read = toKstInstant(Date.parse(instant));

    expect(read).toBe(expected);
    expect(read).not.toBe(instant);
  });
});

describe("toKstTimeOfDay", () => {
  it.each([
    ["2026-10-19T16:30:00Z", "01:30"],
    ["2026-10-19T14:59:59Z", "23:59"],
    ["2026-10-19T15:00:00Z", "00:00"],
    ["2026-10-19T22:05:30Z", "07:05"],
  ])("%s is %s in KST", (instant, expected) => {
    const read = toKstTimeOfDay(new Date(instant));

    expect(read).toBe(expected);
    expect(read).not.toBe(instant.slice(11, 16));
  });
});

const toIsoOrNull = (instant: Date): string | null => (Number.isNaN(instant.getTime()) ? null : instant.toISOString());

describe("toKstDate on an Invalid Date", () => {
  it("throws rather than answer a text that is no calendar date", () => {
    expect(() => toKstDate(new Date(Number.NaN))).toThrow(RangeError);
  });
});

describe("withKstOffset", () => {
  it.each([
    ["2026-10-20T01:30", "2026-10-20T01:30+09:00", "2026-10-19T16:30:00.000Z"],
    ["2026-10-20T23:59:59", "2026-10-20T23:59:59+09:00", "2026-10-20T14:59:59.000Z"],
  ])("reads the wall clock %s as %s", (localDateTime, text, instant) => {
    const written = withKstOffset(localDateTime);

    expect(written).toBe(text);
    expect(toIsoOrNull(new Date(written))).toBe(instant);
  });
});

describe("toKstDateTime", () => {
  it.each([
    ["2026-10-20", "01:30", "2026-10-19T16:30:00.000Z"],
    ["2026-10-20", "00:00", "2026-10-19T15:00:00.000Z"],
    ["2026-10-20", "24:00", "2026-10-20T15:00:00.000Z"],
    ["2026-10-20", "9:05", "2026-10-20T00:05:00.000Z"],
    ["2026-10-20", "25:00", null],
    ["2026-02-30", "09:00", null],
    ["Invalid date", "09:00", null],
  ])("reads %s %s in KST as %s", (date, time, instant) => {
    expect(toIsoOrNull(toKstDateTime(date, time))).toBe(instant);
  });
});

describe("toKstDayStart", () => {
  it.each([
    ["2026-10-19T14:59:59.999Z", "2026-10-18T15:00:00.000Z"],
    ["2026-10-19T15:00:00.000Z", "2026-10-19T15:00:00.000Z"],
    ["2026-10-19T16:30:00.000Z", "2026-10-19T15:00:00.000Z"],
  ])("%s is in the KST day that starts at %s", (instant, start) => {
    expect(toIsoOrNull(toKstDayStart(new Date(instant)))).toBe(start);
  });

  it("is midnight in Asia/Seoul, where the UTC date is still the day before", () => {
    const start = toKstDayStart(new Date("2026-10-19T16:30:00.000Z"));

    expect(start.toISOString()).toBe("2026-10-19T15:00:00.000Z");
    expect(start.toISOString()).not.toBe("2026-10-19T00:00:00.000Z");
  });

  it("answers an Invalid Date for an Invalid Date", () => {
    expect(toKstDayStart(new Date(Number.NaN)).getTime()).toBeNaN();
  });
});

describe("toKstDayBounds", () => {
  it.each([
    ["2026-10-20", "2026-10-19T15:00:00.000Z", "2026-10-20T15:00:00.000Z"],
    ["2026-12-31", "2026-12-30T15:00:00.000Z", "2026-12-31T15:00:00.000Z"],
    ["2028-02-28", "2028-02-27T15:00:00.000Z", "2028-02-28T15:00:00.000Z"],
    ["2026-02-30", null, null],
  ])("bounds %s from %s up to %s", (date, startsAt, endsAt) => {
    const bounds = toKstDayBounds(date);

    expect([toIsoOrNull(bounds.startsAt), toIsoOrNull(bounds.endsAt)]).toEqual([startsAt, endsAt]);
  });
});

describe("parseKstStamp", () => {
  it.each([
    ["2026-10-20 01:30:00", "YYYY-MM-DD HH:mm:ss", "2026-10-19T16:30:00.000Z"],
    ["20261020013000", "YYYYMMDDHHmmss", "2026-10-19T16:30:00.000Z"],
    ["2026-10-20 오전 1:30:00", "YYYY-MM-DD a h:mm:ss", "2026-10-19T16:30:00.000Z"],
    ["2026-10-20 오후 3:05:00", "YYYY-MM-DD a h:mm:ss", "2026-10-20T06:05:00.000Z"],
  ])("reads %s as %s in KST", (text, format, instant) => {
    expect(parseKstStamp(text, format)?.toISOString()).toBe(instant);
  });

  it.each([
    ["2026-10-20 1:30:00", "YYYY-MM-DD HH:mm:ss"],
    ["2026-10-20 01:30:00 ", "YYYY-MM-DD HH:mm:ss"],
    ["2026-02-30 01:30:00", "YYYY-MM-DD HH:mm:ss"],
    ["2026-10-20 PM 3:05:00", "YYYY-MM-DD a h:mm:ss"],
    ["", "YYYYMMDDHHmmss"],
  ])("answers null for %j, which is not %s", (text, format) => {
    expect(parseKstStamp(text, format)).toBeNull();
  });
});

describe("parseKstStampLeniently", () => {
  it.each([
    ["2026-10-20 오전 1:30:00", "YYYY-MM-DD a h:mm:ss", "2026-10-19T16:30:00.000Z"],
    ["2026-10-20 오후 3:05:00", "YYYY-MM-DD a h:mm:ss", "2026-10-20T06:05:00.000Z"],
    ["2026-10-20 15:05:00", "YYYY-MM-DD a h:mm:ss", "2026-10-20T06:05:00.000Z"],
    ["2026-10-20 1:30", "YYYY-MM-DD HH:mm:ss", "2026-10-19T16:30:00.000Z"],
    ["2026-10-20 01:30:00 and more", "YYYY-MM-DD HH:mm:ss", "2026-10-19T16:30:00.000Z"],
    ["2026-10-20", "YYYY-MM-DD HH:mm:ss", "2026-10-19T15:00:00.000Z"],
  ])("reads what it can of %j as %s in KST", (text, format, instant) => {
    expect(toIsoOrNull(parseKstStampLeniently(text, format))).toBe(instant);
  });

  it.each(["", "soon", "Invalid date", "2026-02-30 01:30:00"])("answers an Invalid Date for %j", (text) => {
    expect(parseKstStampLeniently(text, "YYYY-MM-DD HH:mm:ss").getTime()).toBeNaN();
  });
});

describe("formatKstStamp", () => {
  it.each([
    ["YYYY-MM-DD HH:mm:ss", "2026-10-20 01:30:05"],
    ["YYYY-MM-DDTHH:mm:ssZZ", "2026-10-20T01:30:05+0900"],
    ["YYYY-MM-DD a h:mm:ss", "2026-10-20 오전 1:30:05"],
  ])("writes an instant as %s in KST: %s", (format, text) => {
    expect(formatKstStamp(new Date("2026-10-19T16:30:05Z"), format)).toBe(text);
  });

  it('writes an Invalid Date as "Invalid date"', () => {
    expect(formatKstStamp(new Date(Number.NaN), "YYYY-MM-DD HH:mm:ss")).toBe("Invalid date");
  });
});

describe("KST conversions on a host in another zone", () => {
  it.each(["UTC", "Asia/Seoul", "America/Los_Angeles", "Pacific/Kiritimati"])("answers the same when the host zone is %s", (zone) => {
    const hostZone = process.env.TZ;
    let results: Array<string | null>;

    try {
      process.env.TZ = zone;
      const instant = new Date("2026-10-19T16:30:00Z");
      const { startsAt, endsAt } = toKstDayBounds("2026-10-20");
      results = [toKstDate(instant), toIsoOrNull(toKstDateTime("2026-10-20", "01:30")), toIsoOrNull(toKstDayStart(instant)), toIsoOrNull(startsAt), toIsoOrNull(endsAt), formatKstStamp(instant, "HH:mm")];
    } finally {
      process.env.TZ = hostZone;
    }

    expect(results).toEqual(["2026-10-20", "2026-10-19T16:30:00.000Z", "2026-10-19T15:00:00.000Z", "2026-10-19T15:00:00.000Z", "2026-10-20T15:00:00.000Z", "01:30"]);
  });
});
