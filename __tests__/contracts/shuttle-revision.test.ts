/**
 * The server's zod mirror of the crawler's published term version (src/bus/shuttle-facts/bus-shuttle-facts.schema.ts)
 * against the vendored JSON Schema (contracts/consumed/shuttle-revision.schema.json).
 *
 * Each document is judged twice, by the vendored schema through Ajv and by the mirror, and the two verdicts must match:
 * the three term versions the route tests serve (built through the crawler's own models and migration), hand-written
 * ones for each shape the schema allows (a rollback, terms with and without dates, each nullable field null and set,
 * empty lists), each enum value the vendored schema lists, a copy missing each required key the mirror reads, and one
 * break of each rule the schema states. What the mirror accepts it hands over whole: the subject, the term, the version
 * and the facts. A value or a required key the crawler adds, or a key it renames, turns a verdict here. Ajv runs
 * without format checks, which it would refuse to compile; the date pattern still runs, and `publishedAt` is bookkeeping.
 *
 * Four differences are deliberate, and pinned below so a move on either side shows:
 *   - an unknown key: the schema refuses it, the mirror strips it, as every reader of a crawler record does;
 *   - the bookkeeping keys (`_id`, `contentHash`, `source`, `changeId`, `origin`, `rollbackOf`, `publishedAt`): the
 *     schema requires them, the mirror never reads them;
 *   - a weekday in two patterns of one timetable, or a service listed twice in one term, either of which would give
 *     a date two timetables;
 *   - dates that end before they start, and a day no calendar has: the schema lets both through, the crawler's audit
 *     holds them, and the mirror refuses them.
 */
import Ajv2020 from "ajv/dist/2020";
import fs from "fs";
import path from "path";
import { storedTermVersion } from "../../src/bus/shuttle-facts/bus-shuttle-facts.schema";

type Json = Record<string, any>;

const VENDORED = JSON.parse(fs.readFileSync(path.join(__dirname, "../../contracts/consumed/shuttle-revision.schema.json"), "utf8")) as Json;
const FIXTURE = JSON.parse(fs.readFileSync(path.join(__dirname, "../nest/bus/fixtures/shuttle-terms.json"), "utf8")) as { terms: Json[] };
const schemaAccepts = new Ajv2020({ allErrors: true, validateFormats: false }).compile(VENDORED);
const mirrorAccepts = (doc: unknown): boolean => storedTermVersion.safeParse(doc).success;

const [SUMMER, CAMPUS, COMMUTE] = FIXTURE.terms as [Json, Json, Json];
const copy = (doc: Json): Json => JSON.parse(JSON.stringify(doc)) as Json;
const without = (record: Json, key: string): Json => Object.fromEntries(Object.entries(record).filter(([name]) => name !== key));
const BOOKKEEPING = ["_id", "contentHash", "source", "changeId", "origin", "rollbackOf", "publishedAt"];
const read = ({ subject, term, version, facts }: Json): Json => ({ subject, term, version, facts });

const campusWith = (edit: (doc: Json) => void): Json => {
  const doc = copy(CAMPUS);
  edit(doc);
  return doc;
};
const RUN = (): Json => CAMPUS.facts.services[0].timetable[0].runs[0];
const withRun = (patch: Json): Json => campusWith((doc) => Object.assign(doc.facts.services[0].timetable[0].runs[0], patch));
const withPattern = (patch: Json): Json => campusWith((doc) => Object.assign(doc.facts.services[0].timetable[0], patch));
const withTerm = (term: Json): Json => campusWith((doc) => (doc.term = term));
const withService = (patch: Json): Json => campusWith((doc) => Object.assign(doc.facts.services[0], patch));
const withDates = (dates: Json | null): Json => campusWith((doc) => (doc.facts.dates = dates));
const schemaAt = (...keys: string[]): Json => keys.reduce<Json>((node, key) => node[key] as Json, VENDORED);
const enumAt = (...keys: string[]): string[] => schemaAt("$defs", ...keys).enum as string[];

const WRITTEN: Array<[string, Json]> = [
  ["the campus summer term the route tests serve", SUMMER],
  ["the campus second semester the route tests serve", CAMPUS],
  ["the commute pilot the route tests serve, which states its dates", COMMUTE],
  ["a rollback", { ...copy(CAMPUS), origin: "rollback", rollbackOf: 1 }],
  ["a term with dates", withDates({ start: "2026-10-19", end: "2026-12-18" })],
  ["a term with dates of one day", withDates({ start: "2026-12-18", end: "2026-12-18" })],
  ["a service with no fare, a boarding place per route type and stated hours", withService({ fare: null, boarding: [{ routeType: "regular", place: "600주년기념관 앞" }], hours: [{ label: "평일", text: "07:00~18:15" }] })],
  ["a service with hours lines", withService({ hours: ["평일/토요일 07:00 ~ 19:00", "※ (학기중) 07:00 ~ 23:00"] })],
  ["a service whose hours mix both shapes", withService({ hours: [{ label: "평일", text: "07:00~18:15" }, "※ (학기중) 07:00 ~ 23:00"] })],
  ["a run with notes, a skipped stop and two buses", withRun({ notes: "양재역 07:45", stopTimes: ["07:40", null, "08:45"], busCount: 2 })],
  ["a pattern with no run", withPattern({ runs: [] })],
  ["a version with no source", { ...copy(CAMPUS), source: null }],
  ["facts with no service or contact", campusWith((doc) => Object.assign(doc.facts, { services: [], contacts: [], notes: [] }))],
];

const EVERY_VALUE: Array<[string, Json]> = [
  ...enumAt("AcademicPeriod", "properties", "kind").map((kind): [string, Json] => [`kind ${kind}`, withTerm({ year: 2026, kind })]),
  ...(schemaAt("properties", "origin").enum as string[]).map((origin): [string, Json] => [`origin ${origin}`, { ...copy(CAMPUS), origin }]),
];

const REQUIRED_KEYS: Array<[string, Json]> = [
  ...["subject", "term", "version", "facts"].map((key): [string, Json] => [`a version with no ${key}`, without(copy(CAMPUS), key)]),
  ...(schemaAt("$defs", "TermFacts").required as string[]).map((key): [string, Json] => [`facts with no ${key}`, campusWith((doc) => delete doc.facts[key])]),
  ...(schemaAt("$defs", "Service").required as string[]).map((key): [string, Json] => [`a service with no ${key}`, campusWith((doc) => delete doc.facts.services[0][key])]),
  ...(schemaAt("$defs", "Boarding").required as string[]).map((key): [string, Json] => [`a boarding place with no ${key}`, campusWith((doc) => delete doc.facts.services[0].boarding[0][key])]),
  ...(schemaAt("$defs", "StoredHours").required as string[]).map((key): [string, Json] => [`stored hours with no ${key}`, withService({ hours: [without({ label: "평일", text: "07:00~18:15" }, key)] })]),
  ...(schemaAt("$defs", "AcademicPeriod").required as string[]).map((key): [string, Json] => [`a term with no ${key}`, withTerm(without({ year: 2026, kind: "summer" }, key))]),
  ...(schemaAt("$defs", "Dates").required as string[]).map((key): [string, Json] => [`dates with no ${key}`, withDates(without({ start: "2026-10-19", end: "2026-12-18" }, key))]),
  ...(schemaAt("$defs", "DayPattern").required as string[]).map((key): [string, Json] => [`a pattern with no ${key}`, campusWith((doc) => delete doc.facts.services[0].timetable[0][key])]),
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
  ["weekday 0", withPattern({ days: [0] })],
  ["weekday 8", withPattern({ days: [8] })],
  ["a fractional weekday", withPattern({ days: [1.5] })],
  ["an unknown academic kind", withTerm({ year: 2026, kind: "fall" })],
  ["a fractional academic year", withTerm({ year: 2026.5, kind: "summer" })],
  ["dates written with slashes", withDates({ start: "2026/10/19", end: "2026-12-18" })],
  ["a fractional version", { ...copy(CAMPUS), version: 1.5 }],
  ["a version written as text", { ...copy(CAMPUS), version: "1" }],
  ["a fare that is not text", withService({ fare: 0 })],
  ["a boarding place stored as null", campusWith((doc) => (doc.facts.services[0].boarding[0].place = null))],
  ["a title that is not text", campusWith((doc) => (doc.facts.title = 3))],
  ["an hours line that is not text", withService({ hours: [7] })],
  ["an hours entry that is null", withService({ hours: [null] })],
  ["stored hours whose text is not text", withService({ hours: [{ label: "평일", text: 7 }] })],
  ["facts stored as null", { ...copy(CAMPUS), facts: null }],
  ["services that are not a list", campusWith((doc) => (doc.facts.services = {}))],
];

describe("the term version mirror accepts what the vendored schema accepts", () => {
  it.each([...WRITTEN, ...EVERY_VALUE])("accepts %s and hands it over whole", (_name, doc) => {
    const stored = copy(doc);

    const parsed = storedTermVersion.safeParse(stored);

    expect(schemaAccepts(stored)).toBe(true);
    expect(parsed.success && parsed.data).toEqual(read(stored));
  });

  it("has a run of each fixture term version to judge", () => {
    expect([RUN().time, COMMUTE.facts.dates.start, SUMMER.facts.dates]).toEqual(["07:00", "2026-10-19", null]);
  });
});

describe("the term version mirror refuses what the vendored schema refuses", () => {
  it.each([...REQUIRED_KEYS, ...BROKEN_RULES])("refuses %s", (_name, doc) => {
    expect([schemaAccepts(doc), mirrorAccepts(doc)]).toEqual([false, false]);
  });
});

describe("the term version mirror departs from the vendored schema only where it means to", () => {
  it("strips a key it does not know, which the schema refuses", () => {
    const doc = withRun({ confidence: 0.9 });

    const parsed = storedTermVersion.parse(doc);

    expect(schemaAccepts(doc)).toBe(false);
    expect(parsed.facts.services[0]!.timetable[0]!.runs[0]).not.toHaveProperty("confidence");
  });

  it.each(BOOKKEEPING)("reads a version with no %s, which the schema requires and the reader never uses", (key) => {
    const doc = without(copy(CAMPUS), key);

    expect([schemaAccepts(doc), mirrorAccepts(doc)]).toEqual([false, true]);
  });

  it.each([
    ["a weekday in two patterns of one timetable", campusWith((doc) => (doc.facts.services[0].timetable[1].days = [4, 5]))],
    ["a service listed twice in one term", campusWith((doc) => doc.facts.services.push(copy(doc.facts.services[0])))],
    ["dates that end before they start", withDates({ start: "2026-12-18", end: "2026-10-19" })],
    ["a day no calendar has", withDates({ start: "2026-02-30", end: "2026-03-31" })],
  ])("refuses %s, which the schema lets through", (_name, doc) => {
    expect([schemaAccepts(doc), mirrorAccepts(doc)]).toEqual([true, false]);
  });
});
