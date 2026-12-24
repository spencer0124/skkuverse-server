import { shuttleTermVersion } from "../../../__tests__/helpers/bus/shuttle-facts";
import { COMMUTE_PILOT_TERM } from "../../../__tests__/helpers/bus/shuttle-facts";
import { parseTermVersion, storedTermVersion, storedTermVersionIdentity } from "./bus-shuttle-facts.schema";

const read = ({ subject, term, version, facts }: Record<string, any>) => ({ subject, term, version, facts });
const campus = (version = 1) => shuttleTermVersion("shuttle.campus", { year: 2026, kind: "semester2" }, version);
const commute = () => shuttleTermVersion("shuttle.commute-jeongja", COMMUTE_PILOT_TERM);

function issuesOf(doc: unknown): string[] {
  const parsed = storedTermVersion.safeParse(doc);
  return parsed.success ? [] : parsed.error.issues.map((issue) => issue.path.join("."));
}

describe("storedTermVersion", () => {
  it.each([
    ["the campus second semester", campus],
    ["the commute pilot, which states its dates", commute],
  ])("reads %s whole", (_name, build) => {
    const doc = build();

    const parsed = storedTermVersion.safeParse(doc);

    expect(parsed.success && parsed.data).toEqual(read(doc));
  });

  it.each([
    ["hours lines", ["평일/토요일 07:00 ~ 19:00", "※ (학기중) 07:00 ~ 23:00"]],
    ["hours stored as label and text, before they were lines", [{ label: "학기중", text: "월요일~금요일: 07:00 ~ 23:00" }]],
    ["hours of both shapes", [{ label: "학기중", text: "07:00 ~ 23:00" }, "※ (방학중) 07:00 ~ 19:00"]],
  ])("reads %s as they are", (_name, hours) => {
    const doc = campus();
    doc.facts.services[0].hours = hours as never;

    const parsed = storedTermVersion.safeParse(doc);

    expect(parsed.success && parsed.data.facts.services[0]!.hours).toEqual(hours);
  });

  it.each([
    ["a number", [7]],
    ["null", [null]],
    ["a label with no text", [{ label: "학기중" }]],
  ])("refuses an hours entry that is %s, at the entry", (_name, hours) => {
    const doc = campus();
    doc.facts.services[0].hours = hours as never;

    expect(issuesOf(doc).every((path) => path.startsWith("facts.services.0.hours.0"))).toBe(true);
    expect(issuesOf(doc)).not.toEqual([]);
  });

  it.each(Object.keys(storedTermVersion.shape))("refuses a term version with no %s", (key) => {
    const doc = read(campus());
    delete (doc as Record<string, unknown>)[key];

    expect(issuesOf(doc)).toEqual([key]);
  });

  it("refuses a weekday in two patterns of one timetable, at the timetable", () => {
    const doc = campus();
    doc.facts.services[0].timetable[1].days = [4, 5];

    expect(issuesOf(doc)).toEqual(["facts.services.0.timetable"]);
  });

  it("refuses a service listed twice in one term, at the services", () => {
    const doc = campus();
    doc.facts.services.push(structuredClone(doc.facts.services[0]));

    expect(issuesOf(doc)).toEqual(["facts.services"]);
  });

  it.each([
    ["end before they start", { start: "2026-12-18", end: "2026-10-19" }, "facts.dates.end"],
    ["start on a day no calendar has", { start: "2026-02-30", end: "2026-03-31" }, "facts.dates.start"],
  ])("refuses dates that %s", (_name, dates, path) => {
    const doc = commute();
    doc.facts.dates = dates;

    expect(issuesOf(doc)).toEqual([path]);
  });

  it("accepts dates of one day, and a term that states none", () => {
    const oneDay = commute();
    oneDay.facts.dates = { start: "2026-12-18", end: "2026-12-18" };

    expect([issuesOf(oneDay), issuesOf(campus())]).toEqual([[], []]);
  });
});

describe("storedTermVersionIdentity", () => {
  it("reads the term and number of a version whose facts are refused", () => {
    const doc = campus(3);
    doc.facts.services[0].timetable[0].runs[0].time = "25:00";

    const identity = storedTermVersionIdentity.safeParse(read(doc));

    expect(identity.success && identity.data).toEqual({ term: { year: 2026, kind: "semester2" }, version: 3 });
  });
});

describe("parseTermVersion", () => {
  const refused = () => {
    const doc = campus(3);
    doc.facts.services[0].timetable[0].runs[0].time = "25:00";
    return doc;
  };

  it("answers a readable version whole, with no error", () => {
    const { term, version, facts } = campus(2);

    expect(parseTermVersion(campus(2))).toEqual({ stored: { term, version, facts }, error: null });
  });

  it.each([
    ["keeps the term and number of a version whose facts it refuses", refused(), { term: { year: 2026, kind: "semester2" }, version: 3, facts: null }, ["facts.services.0.timetable.0.runs.0.time"]],
    ["answers no term for a version that cannot say it", { ...campus(), term: "2026-2" }, { term: null, version: null, facts: null }, ["term"]],
  ])("%s, and says why", (_name, doc, stored, paths) => {
    const parsed = parseTermVersion(doc);

    expect([parsed.stored, parsed.error?.issues.map(({ path }) => path.join("."))]).toEqual([stored, paths]);
  });
});
