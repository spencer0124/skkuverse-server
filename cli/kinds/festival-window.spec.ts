import { eskaraFestival, eskaraSheet, festivalWorld, type StoredFestivals } from "../../__tests__/helpers/cli/festival-world";
import type { ActivationDoc } from "../../src/map/map.document";
import festivalWindow from "./festival-window";
import type { FestivalWindow } from "./festival-window-time";
import type { CollectionKind, Problem } from "./kind";

const kind = festivalWindow as unknown as CollectionKind<FestivalWindow, ActivationDoc>;
const NAME = "eskara-2026";
const NOW = "2026-09-01T00:00:00Z";
const STORED: StoredFestivals = { festivals: { [NAME]: eskaraFestival() }, sheets: { [NAME]: eskaraSheet() }, now: NOW };
const DAYS: FestivalWindow = { enabled: true, from: "2026-10-01T06:00:00+09:00", until: "2026-10-03T06:00:00+09:00" };

const told = (problems: Problem[]): string[] => problems.map(({ path, message }) => `${path.join(".")}: ${message}`);
const judged = async (after: FestivalWindow | null, stored: StoredFestivals = STORED, verb: "apply" | "undo" | "remove" = "apply"): Promise<string[]> => {
  const [change, world] = [{ name: NAME, before: null, after }, festivalWorld(stored)];
  return told([...(await kind.problems!(change, world)), ...(verb === "apply" ? await kind.editProblems!(change, world) : [])]);
};
const refusals = (window: unknown): string[] => told((kind.fields.safeParse(window).error?.issues ?? []) as Problem[]);

describe("festival-window", () => {
  it.each<[string, Omit<ActivationDoc, "_id" | "updatedAt">, FestivalWindow]>([
    ["an open window", { enabled: true, activeFrom: new Date("2026-08-30T11:29:17.071Z"), activeUntil: new Date("2026-10-02T21:00:00Z") }, { enabled: true, from: "2026-08-30T20:29:17.071+09:00", until: "2026-10-03T06:00:00+09:00" }],
    ["a closed window without an end", { enabled: false, activeFrom: new Date("2026-08-30T15:30:00Z"), activeUntil: null }, { enabled: false, from: "2026-08-31T00:30:00+09:00", until: null }],
  ])("writes %s back to the millisecond", (_what, times, value) => {
    const document = { _id: NAME, ...times, updatedAt: new Date(NOW) };

    expect(kind.documents.toValue([document], NAME)).toEqual(value);
    expect(kind.documents.toDocuments(value, NAME, new Date(NOW))).toEqual([document]);
    expect(refusals(value)).toEqual([]);
  });

  it.each<[string, Partial<FestivalWindow>, string]>([
    ["that is on without an end", { until: null }, "until: a window that is on needs its end, so that no festival stays up by accident"],
    ["that is on without a start", { from: null }, "from: a window that is on needs its start"],
    ["that ends when it starts", { until: DAYS.from }, "until: is not after from"],
  ])("refuses a window %s", (_what, change, refusal) => {
    expect(refusals({ ...DAYS, ...change })).toEqual([refusal]);
  });

  it("opens for a festival with layers and places", async () => {
    expect(await judged(DAYS)).toEqual([]);
  });

  it.each<[string, StoredFestivals, string]>([
    ["layers", { sheets: STORED.sheets! }, ": the map would open on nothing: there is no festival/eskara-2026, so it would have no layers; add it in the same `edit`"],
    ["places", { festivals: STORED.festivals! }, ": the map would open on nothing: there is no festival-places/eskara-2026, so it would have no places; add it in the same `edit`"],
  ])("stays shut for a festival without %s, whichever verb would open it", async (_what, stored, refusal) => {
    expect(await judged(DAYS, { now: NOW, ...stored })).toEqual([refusal]);
    expect(await judged(DAYS, { now: NOW, ...stored }, "undo")).toEqual([refusal]);
    expect(await judged({ ...DAYS, enabled: false }, { now: NOW, ...stored })).toEqual([]);
  });

  it.each<[string, FestivalWindow, boolean]>([
    ["ends as this one starts", { enabled: true, from: "2026-09-20T00:00:00+09:00", until: DAYS.from }, false],
    ["ends a second later than that", { enabled: true, from: "2026-09-20T00:00:00+09:00", until: "2026-10-01T06:00:01+09:00" }, true],
    ["starts as this one ends", { enabled: true, from: DAYS.until, until: "2026-10-09T00:00:00+09:00" }, false],
    ["lies inside it", { enabled: true, from: "2026-10-02T00:00:00+09:00", until: "2026-10-02T01:00:00+09:00" }, true],
    ["is off", { ...DAYS, enabled: false }, false],
    ["never ends", { enabled: true, from: null, until: null }, true],
  ])("judges the window of another festival that %s", async (_what, other, doesOverlap) => {
    const problems = await judged(DAYS, { ...STORED, windows: { "spring-2026": other } });

    expect(problems).toEqual(doesOverlap ? [expect.stringMatching(/^: overlaps festival-window\/spring-2026 \(.* to .*\), and the map shows one festival at a time$/)] : []);
  });

  it("forgets a festival that is over, and never overlaps itself", async () => {
    const over: FestivalWindow = { enabled: true, from: "2026-08-01T00:00:00+09:00", until: "2026-09-01T09:00:00+09:00" };

    expect(await judged({ ...DAYS, from: "2026-08-20T00:00:00+09:00" }, { ...STORED, windows: { "summer-2026": over, [NAME]: DAYS } })).toEqual([]);
  });

  it("refuses to store a window that is past, but lets an undo put one back", async () => {
    const past: FestivalWindow = { enabled: true, from: "2026-08-01T00:00:00+09:00", until: "2026-08-02T00:00:00+09:00" };

    expect(await judged(past)).toEqual(["until: is already past, so nobody would see the festival; now is 2026-09-01T09:00:00+09:00"]);
    expect(await judged(past, STORED, "undo")).toEqual([]);
  });

  it("judges the festival's places when it is turned on, by an edit or an undo, and not when it was on already", async () => {
    const sheet = eskaraSheet();
    const [place] = sheet.places;
    const opensGone = { ...place!, actions: [{ id: "play", label: { ko: "하기" }, actionType: "miniapp" as const, actionValue: "gone-app" }] };
    const stored: StoredFestivals = { ...STORED, sheets: { [NAME]: { ...sheet, places: [opensGone, ...sheet.places.slice(1)] } } };
    const turned = async (before: FestivalWindow | null, after: FestivalWindow): Promise<string[]> => told(await kind.problems!({ name: NAME, before, after }, festivalWorld(stored)));
    const off = { ...DAYS, enabled: false };

    const refusal = [`: festival-places/${NAME} does not fit: places[${place!.id}].actions.0.actionValue "gone-app" names no registered mini app, so the app would leave the button out; \`list mini-app\` prints their ids`];
    expect(await turned(null, DAYS)).toEqual(refusal);
    expect(await turned(off, DAYS)).toEqual(refusal);
    expect(await turned(DAYS, { ...DAYS, until: "2026-10-02T06:00:00+09:00" })).toEqual([]);
    expect(await turned(DAYS, off)).toEqual([]);
  });

  it("can always be removed", async () => {
    expect(await judged(null, { now: NOW, windows: { [NAME]: DAYS } }, "remove")).toEqual([]);
  });

  it.each<[string, FestivalWindow, string[]]>([
    ["fits the days", DAYS, []],
    ["closes before the last day ends", { ...DAYS, until: "2026-10-03T00:00:00+09:00" }, ["until: the festival leaves the map before its last day ends, at 2026-10-03T06:00:00+09:00"]],
    ["misses every day", { enabled: true, from: "2026-09-20T10:00:00+09:00", until: "2026-09-20T10:15:00+09:00" }, [": is on during none of the festival's days: right for a rehearsal, which on production everyone sees"]],
    ["stays up for a week more", { ...DAYS, until: "2026-10-10T06:00:00+09:00" }, ["until: the festival stays on the map 7 days after its last day"]],
    ["is off", { ...DAYS, enabled: false, until: "2026-10-10T06:00:00+09:00" }, []],
  ])("warns about a window that %s only as needed", async (_what, window, warnings) => {
    expect(told(await kind.warnings!(window, NAME, festivalWorld(STORED)))).toEqual(warnings);
  });

  it.each<[string, StoredFestivals, FestivalWindow]>([
    ["the festival's days", STORED, DAYS],
    ["four hours from now for a past festival on development", { ...STORED, target: "development", now: "2026-12-25T01:00:00Z" }, { enabled: true, from: "2026-12-25T10:00:00+09:00", until: "2026-12-25T14:00:00+09:00" }],
    ["blanks for a past festival on production", { ...STORED, now: "2026-12-25T01:00:00Z" }, { enabled: true, from: "", until: "" }],
  ])("starts a new window with %s", async (_what, stored, start) => {
    expect(await kind.starter!(NAME, festivalWorld(stored))).toEqual(start);
  });
});
