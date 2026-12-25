const { momentsFor } = require("../../scripts/verify/moments");

const none = { holidays: [], restDays: [], noServiceDays: [] };
const atOf = (moments: { name: string; at: string }[], name: string) => moments.find((moment) => moment.name === name)?.at;

// 2026-12-25 is a Friday and a public holiday; 14:00 KST is 05:00Z.
const FRIDAY_NOON = new Date("2026-12-25T05:00:00Z");
const NEW_YEAR = { date: "2027-01-01" };

describe("momentsFor", () => {
  it("starts with the instant the data was copied", () => {
    const moments = momentsFor(FRIDAY_NOON, { ...none, holidays: ["2027-01-01"] });

    expect(moments[0]).toEqual({ name: "copy", at: "2026-12-25T14:00:00+09:00" });
  });

  it("takes the next Monday at 00:30 in Korea, which is still Sunday in UTC", () => {
    const moments = momentsFor(FRIDAY_NOON, { ...none, holidays: [NEW_YEAR.date] });

    expect(atOf(moments, "monday")).toBe("2026-12-28T00:30:00+09:00");
    expect(new Date(atOf(moments, "monday")!).getUTCDay()).toBe(0);
  });

  it("takes the same Monday when the copy was made before 00:30 on it, and the next one after", () => {
    const holidays = [NEW_YEAR.date];

    expect(atOf(momentsFor(new Date("2026-12-27T15:10:00Z"), { ...none, holidays }), "monday")).toBe("2026-12-28T00:30:00+09:00");
    expect(atOf(momentsFor(new Date("2026-12-27T15:30:00Z"), { ...none, holidays }), "monday")).toBe("2027-01-04T00:30:00+09:00");
  });

  it("takes the next weekday public holiday after the copy's day, at 08:30", () => {
    const moments = momentsFor(FRIDAY_NOON, { ...none, holidays: ["2026-12-25", "2026-12-26", "2027-01-01", "2027-02-08"] });

    expect(atOf(moments, "holiday")).toBe("2027-01-01T08:30:00+09:00");
  });

  it("refuses data with no weekday public holiday ahead", () => {
    expect(() => momentsFor(FRIDAY_NOON, { ...none, holidays: ["2026-12-25", "2026-12-26"] })).toThrow(/no weekday public holiday after 2026-12-25/);
  });

  it.each([
    ["a school rest day", { restDays: ["2027-01-06"] }, "2027-01-06"],
    ["a rest day that repeats every year", { restDays: ["01-07"] }, "2027-01-07"],
    ["a day a shuttle is taken off", { noServiceDays: ["2027-01-05"] }, "2027-01-05"],
  ])("takes %s that is a weekday and no public holiday as the day without a shuttle", (_case, data, date) => {
    const moments = momentsFor(FRIDAY_NOON, { ...none, holidays: [NEW_YEAR.date], ...data });

    expect(atOf(moments, "no-shuttle")).toBe(`${date}T08:30:00+09:00`);
  });

  it("skips a rest day that is a public holiday or falls on a weekend", () => {
    const moments = momentsFor(FRIDAY_NOON, { ...none, holidays: [NEW_YEAR.date], restDays: ["2026-12-26", "2027-01-01", "2027-01-05"] });

    expect(atOf(moments, "no-shuttle")).toBe("2027-01-05T08:30:00+09:00");
  });

  it("leaves the day without a shuttle out when the data names none", () => {
    const moments = momentsFor(FRIDAY_NOON, { ...none, holidays: [NEW_YEAR.date] });

    expect(moments.map((moment: { name: string }) => moment.name)).toEqual(["copy", "monday", "holiday"]);
  });
});
