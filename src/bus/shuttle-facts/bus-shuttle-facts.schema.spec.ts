/**
 * The mirror of a published shuttle revision as the read parses it (`storedShuttleRevision`): the two revisions the
 * route tests serve pass whole, a copy missing each key of its shape fails, and each check the vendored schema cannot
 * state refuses at its path: a weekday in two patterns of one timetable, a service with two timetables in one period,
 * a dated period that ends before it starts, and a day no calendar has. __tests__/contracts/shuttle-revision.test.ts holds the mirror against the vendored schema.
 */
import { shuttleRevision } from "../../../__tests__/helpers/bus/shuttle-facts";
import { storedShuttleRevision } from "./bus-shuttle-facts.schema";

const read = ({ subject, revision, facts }: Record<string, any>) => ({ subject, revision, facts });

/** Each issue `storedShuttleRevision` finds in `doc`, as its dotted path. */
function issuesOf(doc: unknown): string[] {
  const parsed = storedShuttleRevision.safeParse(doc);
  return parsed.success ? [] : parsed.error.issues.map((issue) => issue.path.join("."));
}

describe("storedShuttleRevision", () => {
  it.each(["shuttle.campus", "shuttle.commute-jeongja"] as const)("reads the %s revision whole", (subject) => {
    // Arrange
    const doc = shuttleRevision(subject);

    // Act
    const parsed = storedShuttleRevision.safeParse(doc);

    // Assert
    expect(parsed.success && parsed.data).toEqual(read(doc));
  });

  it.each(Object.keys(storedShuttleRevision.shape))("refuses a revision with no %s", (key) => {
    // Arrange
    const doc = read(shuttleRevision("shuttle.campus"));
    delete (doc as Record<string, unknown>)[key];

    // Act & Assert
    expect(issuesOf(doc)).toEqual([key]);
  });

  it("refuses a weekday in two patterns of one timetable, at the timetable", () => {
    // Arrange
    const doc = shuttleRevision("shuttle.campus");
    doc.facts.periods[1].timetables[0].patterns[1].days = [4, 5];

    // Act & Assert
    expect(issuesOf(doc)).toEqual(["facts.periods.1.timetables.0.patterns"]);
  });

  it("refuses a service with two timetables in one period, at the period", () => {
    // Arrange
    const doc = shuttleRevision("shuttle.campus");
    const [timetable] = doc.facts.periods[1].timetables;
    doc.facts.periods[1].timetables.push({ ...timetable, patterns: [{ days: [6], runs: [] }] });

    // Act & Assert
    expect(issuesOf(doc)).toEqual(["facts.periods.1.timetables"]);
  });

  it.each([
    ["ends before it starts", { type: "dated", start: "2026-12-18", end: "2026-10-19" }, "facts.periods.0.period.end"],
    ["starts on a day no calendar has", { type: "dated", start: "2026-02-30", end: "2026-03-31" }, "facts.periods.0.period.start"],
  ])("refuses a dated period that %s", (_name, period, path) => {
    // Arrange
    const doc = shuttleRevision("shuttle.commute-jeongja");
    doc.facts.periods[0].period = period;

    // Act & Assert
    expect(issuesOf(doc)).toEqual([path]);
  });

  it("accepts a dated period of one day", () => {
    // Arrange
    const doc = shuttleRevision("shuttle.commute-jeongja");
    doc.facts.periods[0].period = { type: "dated", start: "2026-12-18", end: "2026-12-18" };

    // Act & Assert
    expect(issuesOf(doc)).toEqual([]);
  });
});
