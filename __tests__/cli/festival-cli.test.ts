import fs from "node:fs";
import path from "node:path";
import type { Document } from "mongodb";
import { confirming, DataCli, next, type Doc } from "../helpers/cli/data-cli";
import { DATABASES } from "../helpers/cli/stored-data";
import { eskaraSheet, festivalDaysFromToday, movedTo } from "../helpers/cli/festival-world";
import type { Sheet } from "../../cli/kinds/festival-place";
import type { Ran } from "../helpers/cli/checkout";

const cli = DataCli.forThisFile();
const { run, edit, store, logged } = cli;

const DAYS = festivalDaysFromToday(30);
const [DAY1, DAY2, DAY3] = DAYS;
const SPRING = "spring-2099";
const ALL_THREE = [`festival/${SPRING}`, `festival-places/${SPRING}`, `festival-window/${SPRING}`];

const eventmap = (suffix = "") => cli.client.db(`${DATABASES.MONGO_EVENTMAP_DB_NAME}${suffix}`);
const placesOf = (festival: string, suffix = ""): Promise<Document[]> => eventmap(suffix).collection("places").find({ layerSetId: festival }).sort({ _id: 1 }).toArray();
const windowOf = (festival: string, suffix = ""): Promise<Document | null> => eventmap(suffix).collection("activations").findOne({ _id: festival as never });
const festivalIds = async (suffix = ""): Promise<string[]> =>
  ((await cli.client.db(`${DATABASES.MONGO_CONTENT_DB_NAME}${suffix}`).collection("datasets").findOne({ _id: "map-layer-sets" as never }))!.data.layerSets as Doc[]).map(({ layerSetId }) => layerSetId as string);
const withoutTime = (documents: Document[]): Document[] => documents.map(({ updatedAt: _updatedAt, ...document }) => document);

const PLACES: Sheet = {
  campus: "nsc",
  places: [
    { id: "bar-harbor", category: "bar", title: { ko: "항구 주점" }, lat: 37.2951, lng: 126.971, hours: [{ startAt: `${DAY1}T18:00:00+09:00`, endAt: `${DAY1}T23:00:00+09:00` }], order: 1 },
    { id: "bar-lighthouse", category: "bar", title: { ko: "등대 주점" }, lat: 37.2952, lng: 126.971, hours: [{ startAt: `${DAY2}T18:00:00+09:00`, endAt: null }], order: 2, detail: { kind: "pub", blocks: [{ type: "text", id: "intro", body: { ko: "등대 옆" } }] } },
    { id: "main-stage", category: "main_stage", title: { ko: "무대" }, geometry: { type: "Polygon", coordinates: [[[126.9712, 37.2951], [126.9715, 37.2951], [126.9715, 37.2949], [126.9712, 37.2949], [126.9712, 37.2951]]] }, hours: [], order: 3 },
  ],
};

const filesOf = ({ out }: Ran): string[] => [...out.matchAll(/^ {2}(\/.*\.json)$/gm)].map((match) => match[1] as string);

function change(file: string, fill: (value: Doc) => Doc | void): void {
  const value = JSON.parse(fs.readFileSync(file, "utf8")) as Doc;
  fs.writeFileSync(file, JSON.stringify(fill(value) ?? value, null, 2));
}

function fillFestival(file: string): void {
  change(file, (festival) => {
    const filled = JSON.parse(JSON.stringify(festival).replaceAll('"ko":""', '"ko":"봄 축제"')) as Doc;
    const [day1, day2] = filled.facets[0].options;
    Object.assign(day1, { from: `${DAY1}T06:00:00+09:00`, until: `${DAY2}T06:00:00+09:00` });
    Object.assign(day2, { from: `${DAY2}T06:00:00+09:00`, until: `${DAY3}T06:00:00+09:00` });
    return filled;
  });
}

const openWindow = (window: Doc): void => void Object.assign(window, { enabled: true, from: `${DAY1}T06:00:00+09:00`, until: `${DAY3}T06:00:00+09:00` });

async function openSpring(...flags: string[]): Promise<{ opened: Ran; edited: string }> {
  const opened = await run("edit", ...ALL_THREE, ...flags);
  const [festival, places, window] = filesOf(opened) as [string, string, string];
  fillFestival(festival);
  change(places, () => PLACES as unknown as Doc);
  change(window, openWindow);
  return { opened, edited: next(opened)[1] as string };
}

const storeSpring = async (): Promise<Ran> => store((await openSpring()).edited, "the spring festival");

beforeEach(async () => {
  await Promise.all(["", "_dev"].flatMap((suffix) => [eventmap(suffix).collection("places").deleteMany({}), eventmap(suffix).collection("activations").deleteMany({})]));
  await eventmap().collection("places").createIndex({ location: "2dsphere" });
});

describe("bin/skkuverse-server: a festival", () => {
  it("puts a new one on the map with its layers, places and window in one change, and takes all of it back with one undo", async () => {
    const { edited } = await openSpring();

    const preview = await run("apply", edited);
    const untouched = [await festivalIds(), await placesOf(SPRING), await windowOf(SPRING)];
    const stored = await run(...confirming(preview, "the spring festival"));

    expect(preview).toMatchObject({ code: 0, err: "", out: expect.stringContaining("3 things would change") });
    expect(untouched).toEqual([["eskara-2026"], [], null]);
    expect(stored).toMatchObject({ code: 0, err: "" });
    expect(await festivalIds()).toEqual(["eskara-2026", SPRING]);
    expect((await placesOf(SPRING)).map(({ _id }) => _id)).toEqual([`${SPRING}-bar-harbor`, `${SPRING}-bar-lighthouse`, `${SPRING}-main-stage`]);
    expect(await windowOf(SPRING)).toMatchObject({ enabled: true, activeFrom: new Date(`${DAY1}T06:00:00+09:00`), activeUntil: new Date(`${DAY3}T06:00:00+09:00`) });

    const undone = await run(...confirming(await run("undo", "1"), "called off"));

    expect(undone).toMatchObject({ code: 0, err: "" });
    expect([await festivalIds(), await placesOf(SPRING), await windowOf(SPRING)]).toEqual([["eskara-2026"], [], null]);
    expect((await logged()).map(({ state, undoes }) => [state, undoes])).toEqual([["stored", undefined], ["stored", 1]]);
  });

  it("refuses the starting files as they are, and says all that is missing at once", async () => {
    const opened = await run("edit", ...ALL_THREE);
    for (const file of filesOf(opened)) change(file, (value) => void (value.note = "x"));

    const refused = await run("apply", next(opened)[1] as string);

    expect(refused).toMatchObject({ code: 1, out: "" });
    for (const address of ALL_THREE) expect(refused.err).toContain(address);
    expect(refused.err).toContain("facets[0].options[0].from");
  });

  it("changes one booth's document and no other, and undoes it", async () => {
    await storeSpring();
    const before = await placesOf(SPRING);

    const edited = await edit(`festival-places/${SPRING}`, (sheet) => void (sheet.places[0].title.ko = "새 항구 주점"));
    const preview = await run("apply", edited);
    await run(...confirming(preview));
    const after = await placesOf(SPRING);
    await run(...confirming(await run("undo", "2")));

    expect(preview.out).toContain('~ places[bar-harbor].title.ko  "항구 주점" -> "새 항구 주점"');
    expect(after[0]).toEqual({ ...before[0], title: { ko: "새 항구 주점" }, updatedAt: expect.any(Date) });
    expect(after.slice(1)).toEqual(before.slice(1));
    expect(withoutTime(await placesOf(SPRING))).toEqual(withoutTime(before));
  });

  it("deletes the places left out of the file, each one named before", async () => {
    await storeSpring();
    const before = await placesOf(SPRING);

    const edited = await edit(`festival-places/${SPRING}`, (sheet) => void (sheet.places = sheet.places.slice(2)));
    const preview = await run("apply", edited);
    await run(...confirming(preview, "two bars cancelled"));
    const after = await placesOf(SPRING);
    await run(...confirming(await run("undo", "2")));

    expect(preview.out).toMatch(/^ *- places\[bar-harbor\]/m);
    expect(preview.out).toMatch(/^ *- places\[bar-lighthouse\]/m);
    expect(after).toEqual(before.slice(2));
    expect(withoutTime(await placesOf(SPRING))).toEqual(withoutTime(before));
  });

  it("takes a festival down early by its window alone, and undo puts it back", async () => {
    await storeSpring();
    const [open, places] = [await windowOf(SPRING), await placesOf(SPRING)];

    const removed = await run(...confirming(await run("remove", `festival-window/${SPRING}`), "rain"));
    const closed = await windowOf(SPRING);
    await run(...confirming(await run("undo", "2"), "sun"));

    expect(removed).toMatchObject({ code: 0, err: "" });
    expect(closed).toBeNull();
    expect(await placesOf(SPRING)).toEqual(places);
    expect(await windowOf(SPRING)).toEqual({ ...open, updatedAt: expect.any(Date) });
  });

  it("keeps the layers and the places of a festival whose window is on", async () => {
    await storeSpring();

    const [layers, places] = [await run("remove", `festival/${SPRING}`), await run("remove", `festival-places/${SPRING}`)];

    for (const refused of [layers, places]) expect(refused).toMatchObject({ code: 1, err: expect.stringContaining(`remove festival-window/${SPRING}`) });
    expect(await festivalIds()).toContain(SPRING);
    expect(await placesOf(SPRING)).toHaveLength(3);
  });

  it("lets a festival go whole once its window is gone, from the places to the layers", async () => {
    await storeSpring();

    for (const address of [...ALL_THREE].reverse()) expect(await run(...confirming(await run("remove", address), "over"))).toMatchObject({ code: 0 });

    expect([await festivalIds(), await placesOf(SPRING), await windowOf(SPRING)]).toEqual([["eskara-2026"], [], null]);
  });

  it("refuses a window that overlaps another festival's, stored before or opened by the same command", async () => {
    await eventmap().collection("places").insertOne({ _id: "eskara-2026-a" as never, layerSetId: "eskara-2026", campus: "nsc", category: "bar", location: { type: "Point", coordinates: [126.97, 37.29] }, title: { ko: "가" }, subtitle: null, hours: [], fields: [], actions: [], order: 1, facets: {}, orderByOption: {}, detail: null, updatedAt: new Date(0) });
    const both = await run("edit", ...ALL_THREE, "festival-window/eskara-2026");
    const files = filesOf(both);
    fillFestival(files[0] as string);
    change(files[1] as string, () => PLACES as unknown as Doc);
    for (const file of files.slice(2)) change(file, openWindow);

    const together = await run("apply", next(both)[1] as string);
    await storeSpring();
    const later = await run("apply", await edit("festival-window/eskara-2026", openWindow));

    expect(files).toHaveLength(4);
    expect(together.err).toContain(`festival-window/eskara-2026  overlaps festival-window/${SPRING}`);
    expect(together.err).toContain(`festival-window/${SPRING}  overlaps festival-window/eskara-2026`);
    expect(later).toMatchObject({ code: 1, err: expect.stringContaining(`overlaps festival-window/${SPRING}`) });
    expect(await windowOf("eskara-2026")).toBeNull();
  });

  it("does not open a sheet with a place it could not write back, and names the place", async () => {
    await storeSpring();
    await eventmap().collection("places").updateOne({ _id: `${SPRING}-bar-harbor` as never }, { $set: { sponsor: "x" } });

    const refused = await run("edit", `festival-places/${SPRING}`);
    const checked = await run("check", "festival-places");

    expect(refused).toMatchObject({ code: 1, out: "", err: expect.stringContaining(`places[${SPRING}-bar-harbor]`) });
    expect(refused.err).toContain("sponsor");
    expect(checked.out).toContain("sponsor");
  });

  it("rehearses on development with the files of a production edit, and leaves production alone", async () => {
    const { edited } = await openSpring();
    const opened = await run("edit", ...ALL_THREE, "--dev");
    const folder = path.join(cli.checkout.dir, ".data/edits");
    for (const address of ALL_THREE) fs.copyFileSync(path.join(folder, edited, `${address}.json`), path.join(folder, next(opened)[1] as string, `${address}.json`));

    const stored = await store(next(opened)[1] as string, "rehearsal", "--dev");

    expect(stored).toMatchObject({ code: 0, out: expect.stringContaining("in development") });
    expect(await festivalIds("_dev")).toContain(SPRING);
    expect(await placesOf(SPRING, "_dev")).toHaveLength(3);
    expect(await windowOf(SPRING, "_dev")).not.toBeNull();
    expect([await festivalIds(), await placesOf(SPRING), await windowOf(SPRING)]).toEqual([["eskara-2026"], [], null]);
  });

  it("finds nothing to change in the whole sheet of a stored festival, and nothing wrong with it", async () => {
    const sheet = JSON.parse(JSON.stringify(movedTo(DAYS, eskaraSheet())).replaceAll("example_club_", "club_")) as Doc;
    await store(await edit("festival/eskara-2026", (festival) => void Object.assign(festival, movedTo(DAYS, festival))));
    await store(await edit("festival-places/eskara-2026", (places) => void Object.assign(places, sheet)));

    const untouched = await run("apply", await edit("festival-places/eskara-2026", (places) => void (places.places = [...places.places].reverse())));
    const checked = await run("check", "festival-places");

    expect(untouched).toMatchObject({ code: 0, out: expect.stringMatching(/nothing/i) });
    expect(checked).toMatchObject({ code: 0, err: "" });
    expect(await placesOf("eskara-2026")).toHaveLength(77);
  });
});
