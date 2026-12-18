/**
 * The server's zod mirror of the crawler's published shuttle revision (src/bus/shuttle-facts/bus-shuttle-facts.schema.ts)
 * against the vendored JSON Schema (contracts/consumed/shuttle-revision.schema.json).
 *
 * Each document is judged twice, by the vendored schema through Ajv and by the mirror, and the two verdicts must match:
 * the two revisions the route tests serve (built through the crawler's own models and audit), hand-written ones for
 * each shape the schema allows (a dated and an academic period, a rollback, each nullable field null and set, empty
 * lists), each enum value the vendored schema lists, a copy missing each required key the mirror reads, and one break
 * of each rule the schema states. What the mirror accepts it hands over whole: the subject, the revision and the
 * facts. A value or a required key the crawler adds, or a key it renames, turns a verdict here. Ajv runs without
 * format checks, which it would refuse to compile; the date pattern still runs, and `publishedAt` is bookkeeping.
 *
 * Six differences are deliberate, and pinned below so a move on either side shows:
 *   - an unknown key: the schema refuses it, the mirror strips it, as every reader of a crawler record does;
 *   - the bookkeeping keys (`_id`, `contentHash`, `sources`, `changeId`, `origin`, `rollbackOf`, `publishedAt`): the
 *     schema requires them, the mirror never reads them;
 *   - a weekday in two patterns of one timetable, or a service with two timetables in one period, either of which
 *     would give a date two timetables;
 *   - a dated period that ends before it starts;
 *   - a day no calendar has: the schema lets the last four through, the crawler's audit holds them, and the mirror
 *     refuses them.
 */
import Ajv2020 from "ajv/dist/2020";
import fs from "fs";
import path from "path";
import { storedShuttleRevision } from "../../src/bus/shuttle-facts/bus-shuttle-facts.schema";

type Json = Record<string, any>;

const VENDORED = JSON.parse(fs.readFileSync(path.join(__dirname, "../../contracts/consumed/shuttle-revision.schema.json"), "utf8")) as Json;
const FIXTURE = JSON.parse(fs.readFileSync(path.join(__dirname, "../nest/bus/fixtures/shuttle-revisions.json"), "utf8")) as { revisions: Json[] };
const schemaAccepts = new Ajv2020({ allErrors: true, validateFormats: false }).compile(VENDORED);
const mirrorAccepts = (doc: unknown): boolean => storedShuttleRevision.safeParse(doc).success;

const [CAMPUS, COMMUTE] = FIXTURE.revisions as [Json, Json];
const copy = (doc: Json): Json => JSON.parse(JSON.stringify(doc)) as Json;
const without = (record: Json, key: string): Json => Object.fromEntries(Object.entries(record).filter(([name]) => name !== key));
const BOOKKEEPING = ["_id", "contentHash", "sources", "changeId", "origin", "rollbackOf", "publishedAt"];
const read = ({ subject, revision, facts }: Json): Json => ({ subject, revision, facts });

/** The campus revision with `edit` applied to a copy. */
const campusWith = (edit: (doc: Json) => void): Json => {
  const doc = copy(CAMPUS);
  edit(doc);
  return doc;
};
const RUN = (): Json => CAMPUS.facts.periods[0].timetables[0].patterns[0].runs[0];
const withRun = (patch: Json): Json => campusWith((doc) => Object.assign(doc.facts.periods[0].timetables[0].patterns[0].runs[0], patch));
const withPattern = (patch: Json): Json => campusWith((doc) => Object.assign(doc.facts.periods[0].timetables[0].patterns[0], patch));
const withPeriodKey = (key: Json): Json => campusWith((doc) => (doc.facts.periods[0].period = key));
const withService = (patch: Json): Json => campusWith((doc) => Object.assign(doc.facts.services[0], patch));
const schemaAt = (...keys: string[]): Json => keys.reduce<Json>((node, key) => node[key] as Json, VENDORED);
const enumAt = (...keys: string[]): string[] => schemaAt("$defs", ...keys).enum as string[];

const WRITTEN: Array<[string, Json]> = [
  ["the campus revision the route tests serve", CAMPUS],
  ["the commute revision the route tests serve", COMMUTE],
  ["a rollback", { ...copy(CAMPUS), origin: "rollback", rollbackOf: 1 }],
  ["a period with no label", campusWith((doc) => (doc.facts.periods[0].label = null))],
  ["a service with no fare, a boarding place per route type and stated hours", withService({ fare: null, boarding: [{ routeType: "regular", place: "600주년기념관 앞" }], hours: [{ label: "평일", text: "07:00~18:15" }] })],
  ["a run with notes, a skipped stop and two buses", withRun({ notes: "양재역 07:45", stopTimes: ["07:40", null, "08:45"], busCount: 2 })],
  ["a run carried from the previous period", withRun({ basis: "previous" })],
  ["a pattern with no run", withPattern({ runs: [] })],
  ["a source with neither a label nor a post id", { ...copy(CAMPUS), sources: [{ url: "https://www.skku.edu/", label: null, postId: null }] }],
  ["facts with no service, period or contact", { ...copy(CAMPUS), facts: { services: [], periods: [], contacts: [] } }],
];

const EVERY_VALUE: Array<[string, Json]> = [
  ...enumAt("AcademicPeriod", "properties", "kind").map((kind): [string, Json] => [`kind ${kind}`, withPeriodKey({ type: "academic", year: 2026, kind })]),
  ...enumAt("Run", "properties", "basis").map((basis): [string, Json] => [`basis ${basis}`, withRun({ basis })]),
  ...(schemaAt("properties", "origin").enum as string[]).map((origin): [string, Json] => [`origin ${origin}`, { ...copy(CAMPUS), origin }]),
];

const REQUIRED_KEYS: Array<[string, Json]> = [
  ...["subject", "revision", "facts"].map((key): [string, Json] => [`a revision with no ${key}`, without(copy(CAMPUS), key)]),
  ...(schemaAt("$defs", "ShuttleFacts").required as string[]).map((key): [string, Json] => [`facts with no ${key}`, campusWith((doc) => delete doc.facts[key])]),
  ...(schemaAt("$defs", "Service").required as string[]).map((key): [string, Json] => [`a service with no ${key}`, campusWith((doc) => delete doc.facts.services[0][key])]),
  ...(schemaAt("$defs", "Boarding").required as string[]).map((key): [string, Json] => [`a boarding place with no ${key}`, campusWith((doc) => delete doc.facts.services[0].boarding[0][key])]),
  ...(schemaAt("$defs", "Hours").required as string[]).map((key): [string, Json] => [`hours with no ${key}`, withService({ hours: [without({ label: "평일", text: "07:00~18:15" }, key)] })]),
  ...(schemaAt("$defs", "Period").required as string[]).map((key): [string, Json] => [`a period with no ${key}`, campusWith((doc) => delete doc.facts.periods[0][key])]),
  ...(schemaAt("$defs", "AcademicPeriod").required as string[]).map((key): [string, Json] => [`an academic period with no ${key}`, withPeriodKey(without({ type: "academic", year: 2026, kind: "summer" }, key))]),
  ...(schemaAt("$defs", "DatedPeriod").required as string[]).map((key): [string, Json] => [`a dated period with no ${key}`, withPeriodKey(without({ type: "dated", start: "2026-10-19", end: "2026-12-18" }, key))]),
  ...(schemaAt("$defs", "Timetable").required as string[]).map((key): [string, Json] => [`a timetable with no ${key}`, campusWith((doc) => delete doc.facts.periods[0].timetables[0][key])]),
  ...(schemaAt("$defs", "DayPattern").required as string[]).map((key): [string, Json] => [`a pattern with no ${key}`, campusWith((doc) => delete doc.facts.periods[0].timetables[0].patterns[0][key])]),
  ...(schemaAt("$defs", "Run").required as string[]).map((key): [string, Json] => [`a run with no ${key}`, withRun({ [key]: undefined })]),
  ...(schemaAt("$defs", "Contact").required as string[]).map((key): [string, Json] => [`a contact with no ${key}`, campusWith((doc) => delete doc.facts.contacts[0][key])]),
].map(([name, doc]): [string, Json] => [name, copy(doc)]);

const BROKEN_RULES: Array<[string, Json]> = [
  ["a time past 23:59", withRun({ time: "24:00" })],
  ["a time with no leading zero", withRun({ time: "9:00" })],
  ["a stop time that is no clock", withRun({ stopTimes: ["10:00", "noon"] })],
  ["a fractional bus count", withRun({ busCount: 1.5 })],
  ["notes that are not text", withRun({ notes: 3 })],
  ["a run with no route type", withRun({ routeType: null })],
  ["an unknown basis", withRun({ basis: "guessed" })],
  ["weekday 0", withPattern({ days: [0] })],
  ["weekday 8", withPattern({ days: [8] })],
  ["a fractional weekday", withPattern({ days: [1.5] })],
  ["an unknown academic kind", withPeriodKey({ type: "academic", year: 2026, kind: "fall" })],
  ["an unknown period type", withPeriodKey({ type: "weekly", start: "2026-10-19", end: "2026-12-18" })],
  ["a date written with slashes", withPeriodKey({ type: "dated", start: "2026/10/19", end: "2026-12-18" })],
  ["a fractional academic year", withPeriodKey({ type: "academic", year: 2026.5, kind: "summer" })],
  ["a fractional revision", { ...copy(CAMPUS), revision: 1.5 }],
  ["a revision written as text", { ...copy(CAMPUS), revision: "1" }],
  ["a fare that is not text", withService({ fare: 0 })],
  ["a boarding place stored as null", campusWith((doc) => (doc.facts.services[0].boarding[0].place = null))],
  ["a period label that is not text", campusWith((doc) => (doc.facts.periods[0].label = 3))],
  ["facts stored as null", { ...copy(CAMPUS), facts: null }],
  ["periods that are not a list", campusWith((doc) => (doc.facts.periods = {}))],
];

describe("the shuttle revision mirror accepts what the vendored schema accepts", () => {
  it.each([...WRITTEN, ...EVERY_VALUE])("accepts %s and hands it over whole", (_name, doc) => {
    // Arrange
    const stored = copy(doc);

    // Act
    const parsed = storedShuttleRevision.safeParse(stored);

    // Assert
    expect(schemaAccepts(stored)).toBe(true);
    expect(parsed.success && parsed.data).toEqual(read(stored));
  });

  it("has a run of each fixture revision to judge", () => {
    // Act & Assert
    expect([RUN().time, COMMUTE.facts.periods[0].period.type]).toEqual(["10:00", "dated"]);
  });
});

describe("the shuttle revision mirror refuses what the vendored schema refuses", () => {
  it.each([...REQUIRED_KEYS, ...BROKEN_RULES])("refuses %s", (_name, doc) => {
    // Act & Assert
    expect([schemaAccepts(doc), mirrorAccepts(doc)]).toEqual([false, false]);
  });
});

describe("the shuttle revision mirror departs from the vendored schema only where it means to", () => {
  it("strips a key it does not know, which the schema refuses", () => {
    // Arrange
    const doc = withRun({ confidence: 0.9 });

    // Act
    const parsed = storedShuttleRevision.parse(doc);

    // Assert
    expect(schemaAccepts(doc)).toBe(false);
    expect(parsed.facts.periods[0]!.timetables[0]!.patterns[0]!.runs[0]).not.toHaveProperty("confidence");
  });

  it.each(BOOKKEEPING)("reads a revision with no %s, which the schema requires and the reader never uses", (key) => {
    // Arrange
    const doc = without(copy(CAMPUS), key);

    // Act & Assert
    expect([schemaAccepts(doc), mirrorAccepts(doc)]).toEqual([false, true]);
  });

  it.each([
    ["a weekday in two patterns of one timetable", campusWith((doc) => (doc.facts.periods[1].timetables[0].patterns[1].days = [4, 5]))],
    ["a service with two timetables in one period", campusWith((doc) => doc.facts.periods[1].timetables.push({ ...doc.facts.periods[1].timetables[0], patterns: [] }))],
    ["a dated period that ends before it starts", withPeriodKey({ type: "dated", start: "2026-12-18", end: "2026-10-19" })],
    ["a day no calendar has", withPeriodKey({ type: "dated", start: "2026-02-30", end: "2026-03-31" })],
  ])("refuses %s, which the schema lets through", (_name, doc) => {
    // Act & Assert
    expect([schemaAccepts(doc), mirrorAccepts(doc)]).toEqual([true, false]);
  });
});
