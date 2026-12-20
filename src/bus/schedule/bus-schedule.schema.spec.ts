import { busOverrideDoc, busScheduleDoc, weekQuery } from "./bus-schedule.schema";

const PATTERN = { serviceId: "campus-inja", patternId: "weekday", days: [1, 2], entries: [{ time: "08:00" }] };
const OVERRIDE = { serviceId: "campus-inja", date: "2026-10-21", type: "replace", label: null, notices: [{ style: "info", text: "x" }], entries: [] };

describe("busScheduleDoc", () => {
  it("accepts a pattern as the scripts write it, keeping each entry object", () => {
    const parsed = busScheduleDoc.parse(PATTERN);

    expect(parsed).toEqual(PATTERN);
    expect(parsed.entries[0]).toBe(PATTERN.entries[0]);
  });

  it.each(["serviceId", "patternId", "days", "entries"])("rejects a pattern without %s", (field) => {
    const copy = Object.fromEntries(Object.entries(PATTERN).filter(([key]) => key !== field));

    expect(busScheduleDoc.safeParse(copy).success).toBe(false);
  });
});

describe("busOverrideDoc", () => {
  it("accepts an override, keeping each notice object", () => {
    const parsed = busOverrideDoc.parse(OVERRIDE);

    expect(parsed.notices[0]).toBe(OVERRIDE.notices[0]);
  });

  it.each(["serviceId", "date", "type", "entries", "notices"])("rejects an override without %s", (field) => {
    const copy = Object.fromEntries(Object.entries(OVERRIDE).filter(([key]) => key !== field));

    expect(busOverrideDoc.safeParse(copy).success).toBe(false);
  });
});

describe("busOverrideDoc by type: only replace serves entries, and noService closes the day without them", () => {
  const NO_SERVICE = { serviceId: "campus-inja", date: "2026-10-01", type: "noService", label: "축제", notices: [] };

  it("accepts a noService override without entries", () => {
    expect(busOverrideDoc.safeParse(NO_SERVICE).success).toBe(true);
  });

  it("rejects a replace override without entries", () => {
    expect(busOverrideDoc.safeParse({ ...NO_SERVICE, type: "replace" }).success).toBe(false);
  });

  it.each(["noservice", "Replace", "closed", ""])("rejects the type %j", (type) => {
    expect(busOverrideDoc.safeParse({ ...OVERRIDE, type }).success).toBe(false);
  });
});

describe("weekQuery", () => {
  it.each([
    [{}, true],
    [{ from: "2026-03-09" }, true],
    [{ from: "bad" }, false],
    [{ from: "2026-3-9" }, false],
    [{ from: "" }, false],
    [{ from: ["2026-03-09", "2026-03-10"] }, false],
  ])("%j → %s", (query, expected) => {
    expect(weekQuery.safeParse(query).success).toBe(expected);
  });

  it("refuses a repeated from with the date-format message", () => {
    const result = weekQuery.safeParse({ from: ["2026-03-09", "2026-03-10"] });

    expect(result.error?.issues.map((issue) => issue.message)).toEqual(["from must be YYYY-MM-DD"]);
  });
});
