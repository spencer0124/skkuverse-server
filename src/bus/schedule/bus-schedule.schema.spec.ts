import { z } from "zod";
import { busOverrideDoc, busScheduleDoc, weekQuery, writableBusOverride } from "./bus-schedule.schema";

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

describe("writableBusOverride", () => {
  const RUN = { time: "10:30", routeType: "regular", busCount: 2, notes: null, stopTimes: ["10:30", null] };
  const EXTRA = { serviceId: "campus-jain", date: "2026-12-23", type: "replace", label: null, notices: [{ style: "info", text: "증편 운행" }], entries: [RUN] };
  const CLOSED = { serviceId: "campus-jain", date: "2026-12-24", type: "noService", label: "종강", notices: [{ style: "warning", text: "운행하지 않아요" }] };
  const withRun = (extra: Record<string, unknown>) => ({ ...EXTRA, entries: [{ ...RUN, ...extra }] });
  const without = (doc: Record<string, unknown>, field: string) => Object.fromEntries(Object.entries(doc).filter(([key]) => key !== field));
  const issuesOf = (doc: unknown): string[] => writableBusOverride.safeParse(doc).error?.issues.map(({ path, message }) => `${path.join(".")}: ${message}`) ?? [];

  it.each([
    ["extra runs", EXTRA],
    ["extra runs with no notice", { ...EXTRA, notices: [] }],
    ["a run with no stop times", { ...EXTRA, entries: [without(RUN, "stopTimes")] }],
    ["two route types at one time", { ...EXTRA, entries: [RUN, { ...RUN, routeType: "hakbu" }] }],
    ["a closed day with a notice", CLOSED],
  ])("accepts %s, as the server's read does, changing nothing", (_name, doc) => {
    expect(writableBusOverride.parse(doc)).toEqual(doc);
    expect(busOverrideDoc.safeParse(doc).success).toBe(true);
  });

  it.each(["serviceId", "date", "type", "label", "notices", "entries"])("refuses extra runs without %s", (field) => {
    expect(writableBusOverride.safeParse(without(EXTRA, field)).success).toBe(false);
  });

  it.each([
    ["an unknown key", { ...EXTRA, lable: "x" }, /lable/],
    ["an unknown key in a run", withRun({ bus: 1 }), /^entries\.0: .*bus/],
    ["a stored position, which the server derives", withRun({ index: 1 }), /^entries\.0: .*index/],
    ["an unknown key in a notice", { ...EXTRA, notices: [{ style: "info", text: "x", source: "service" }] }, /^notices\.0: .*source/],
    ["a service the code does not define", { ...EXTRA, serviceId: "campus-jaja" }, /^serviceId: /],
    ["a date without padding", { ...EXTRA, date: "2026-12-4" }, /^date: /],
    ["a date no calendar holds", { ...EXTRA, date: "2026-02-30" }, /^date: /],
    ["an empty label", { ...EXTRA, label: "" }, /^label: /],
    ["a notice style the app does not draw", { ...EXTRA, notices: [{ style: "error", text: "x" }] }, /^notices\.0\.style: /],
    ["an empty notice", { ...EXTRA, notices: [{ style: "info", text: "" }] }, /^notices\.0\.text: /],
    ["special runs with no run", { ...EXTRA, entries: [] }, /^entries: .*noService/],
    ["a time past midnight", withRun({ time: "24:00", stopTimes: undefined }), /^entries\.0\.time: /],
    ["a time without padding", withRun({ time: "9:30", stopTimes: undefined }), /^entries\.0\.time: /],
    ["no bus", withRun({ busCount: 0 }), /^entries\.0\.busCount: /],
    ["half a bus", withRun({ busCount: 1.5 }), /^entries\.0\.busCount: /],
    ["an empty note", withRun({ notes: "" }), /^entries\.0\.notes: /],
    ["one stop time", withRun({ stopTimes: ["10:30"] }), /^entries\.0\.stopTimes: /],
    ["a first stop at another time", withRun({ stopTimes: ["10:31", null] }), /^entries\.0\.stopTimes\.0: .*10:30/],
    ["stop times that go back past an estimated stop", withRun({ stopTimes: ["10:30", null, "10:29"] }), /^entries\.0\.stopTimes\.2: .*10:30/],
    ["one run listed twice", { ...EXTRA, entries: [RUN, RUN] }, /^entries\.1: .*twice/],
    ["runs out of order", { ...EXTRA, entries: [RUN, { ...RUN, time: "10:00", stopTimes: ["10:00", null] }] }, /^entries\.1\.time: .*10:30/],
    ["a closed day with no notice, which the app skips", { ...CLOSED, notices: [] }, /^notices: .*skips/],
    ["a closed day that lists runs", { ...CLOSED, entries: [RUN] }, /entries/],
  ])("refuses %s", (_name, doc, issue) => {
    const issues = issuesOf(doc);

    expect(issues).toEqual([expect.stringMatching(issue)]);
  });

  it("reports every problem of a document at once", () => {
    const issues = issuesOf({ ...withRun({ busCount: 0 }), label: "", date: "2026-02-30" });

    expect(issues.map((issue) => issue.split(":")[0]).sort()).toEqual(["date", "entries.0.busCount", "label"]);
  });

  it("describes every field for the person who fills it in", () => {
    const undescribed = (node: any, path: string): string[] =>
      [...(node.anyOf ?? node.oneOf ?? []), ...(node.items ? [node.items] : [])]
        .flatMap((child) => undescribed(child, path))
        .concat(Object.entries<any>(node.properties ?? {}).flatMap(([key, child]) => [...(child.description ? [] : [`${path}${key}`]), ...undescribed(child, `${path}${key}.`)]));

    expect(undescribed(z.toJSONSchema(writableBusOverride), "")).toEqual([]);
  });
});
