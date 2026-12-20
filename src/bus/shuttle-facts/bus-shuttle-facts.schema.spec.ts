import { shuttleTermVersion } from "../../../__tests__/helpers/bus/shuttle-facts";
import { COMMUTE_PILOT_TERM } from "../../../__tests__/helpers/bus/shuttle-facts";
import { storedTermVersion, storedTermVersionIdentity } from "./bus-shuttle-facts.schema";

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
