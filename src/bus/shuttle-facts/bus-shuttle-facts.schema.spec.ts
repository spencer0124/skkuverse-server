/**
 * The mirror of a term version as the read parses it (`storedTermVersion`): the term versions the route tests serve pass
 * whole, a copy missing each key of its shape fails, and each check the vendored schema cannot state refuses at its
 * path: a weekday in two patterns of one timetable, a service listed twice in one term, dates that end before they
 * start, and a day no calendar has. The identity of a version is readable when its facts are not.
 * __tests__/contracts/shuttle-revision.test.ts holds the mirror against the vendored schema.
 */
import { shuttleTermVersion } from "../../../__tests__/helpers/bus/shuttle-facts";
import { COMMUTE_PILOT_TERM } from "../../../__tests__/helpers/bus/shuttle-facts";
import { storedTermVersion, storedTermVersionIdentity } from "./bus-shuttle-facts.schema";

const read = ({ subject, term, version, facts }: Record<string, any>) => ({ subject, term, version, facts });
const campus = (version = 1) => shuttleTermVersion("shuttle.campus", { year: 2026, kind: "semester2" }, version);
const commute = () => shuttleTermVersion("shuttle.commute-jeongja", COMMUTE_PILOT_TERM);

/** Each issue `storedTermVersion` finds in `doc`, as its dotted path. */
function issuesOf(doc: unknown): string[] {
  const parsed = storedTermVersion.safeParse(doc);
  return parsed.success ? [] : parsed.error.issues.map((issue) => issue.path.join("."));
}

describe("storedTermVersion", () => {
  it.each([
    ["the campus second semester", campus],
    ["the commute pilot, which states its dates", commute],
  ])("reads %s whole", (_name, build) => {
    // Arrange
    const doc = build();

    // Act
    const parsed = storedTermVersion.safeParse(doc);

    // Assert
    expect(parsed.success && parsed.data).toEqual(read(doc));
  });

  it.each(Object.keys(storedTermVersion.shape))("refuses a term version with no %s", (key) => {
    // Arrange
    const doc = read(campus());
    delete (doc as Record<string, unknown>)[key];

    // Act & Assert
    expect(issuesOf(doc)).toEqual([key]);
  });

  it("refuses a weekday in two patterns of one timetable, at the timetable", () => {
    // Arrange
    const doc = campus();
    doc.facts.services[0].timetable[1].days = [4, 5];

    // Act & Assert
    expect(issuesOf(doc)).toEqual(["facts.services.0.timetable"]);
  });

  it("refuses a service listed twice in one term, at the services", () => {
    // Arrange
    const doc = campus();
    doc.facts.services.push(structuredClone(doc.facts.services[0]));

    // Act & Assert
    expect(issuesOf(doc)).toEqual(["facts.services"]);
  });

  it.each([
    ["end before they start", { start: "2026-12-18", end: "2026-10-19" }, "facts.dates.end"],
    ["start on a day no calendar has", { start: "2026-02-30", end: "2026-03-31" }, "facts.dates.start"],
  ])("refuses dates that %s", (_name, dates, path) => {
    // Arrange
    const doc = commute();
    doc.facts.dates = dates;

    // Act & Assert
    expect(issuesOf(doc)).toEqual([path]);
  });

  it("accepts dates of one day, and a term that states none", () => {
    // Arrange
    const oneDay = commute();
    oneDay.facts.dates = { start: "2026-12-18", end: "2026-12-18" };

    // Act & Assert
    expect([issuesOf(oneDay), issuesOf(campus())]).toEqual([[], []]);
  });
});

describe("storedTermVersionIdentity", () => {
  it("reads the term and number of a version whose facts are refused", () => {
    // Arrange
    const doc = campus(3);
    doc.facts.services[0].timetable[0].runs[0].time = "25:00";

    // Act
    const identity = storedTermVersionIdentity.safeParse(read(doc));

    // Assert
    expect(identity.success && identity.data).toEqual({ term: { year: 2026, kind: "semester2" }, version: 3 });
  });
});
