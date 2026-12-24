import { spawnSync } from "node:child_process";
import fs from "node:fs";
import type { Document } from "mongodb";
import { DATABASES, type Ran } from "../helpers/cli/checkout";
import { DataCli, LOGIN, type Doc, type Fill } from "../helpers/cli/data-cli";
import { festivalDaysFromToday, festivalNamed, movedTo } from "../helpers/cli/festival-world";
import { type Command, runFailing, whileHeldAt } from "../helpers/cli/held-commands";
import { type Sheet, toPlaceDocuments } from "../../cli/kinds/festival-place";

const cli = DataCli.forThisFile();
const { content, datasetOf, stopOf, logged, ready, readyToRemove, readyToUndo, run } = cli;

const DAYS = festivalDaysFromToday(30);
const [DAY1, , DAY3] = DAYS;
const [SPRING, AUTUMN] = ["spring-2099", "autumn-2099"] as const;
const FIRST_WRITE: Command = { command: "insert", namespace: "content.data_changes" };

const eventmap = () => cli.client.db(DATABASES.MONGO_EVENTMAP_DB_NAME);
const places = () => eventmap().collection("places");
const windows = () => eventmap().collection("activations");

const bar = (id: string, i: number) => ({ id, category: "bar", title: { ko: `주점 ${id}` }, lat: 37.295 + i / 10_000, lng: 126.971, hours: [{ startAt: `${DAY1}T18:00:00+09:00`, endAt: `${DAY1}T23:00:00+09:00` }], order: i });
const SHEET = { campus: "nsc", places: [bar("a", 1), bar("b", 2), bar("c", 3)] } as Sheet;

const titlesOf = async (festival: string): Promise<string[]> => (await places().find({ layerSetId: festival }).sort({ _id: 1 }).toArray()).map(({ title }) => title.ko as string);
const labelOf = async (id: string): Promise<string> => ((await datasetOf("taxi-pool-places")).data.places as Doc[]).find((place) => place.id === id)!.label as string;

const openAllDays = (window: Doc): void => void Object.assign(window, { enabled: true, from: `${DAY1}T07:00:00+09:00`, until: `${DAY3}T06:00:00+09:00` });
const renamePlace = (i: number, ko: string) => (sheet: Doc) => void (sheet.places[i].title.ko = ko);

beforeEach(async () => {
  await Promise.all([places().deleteMany({}), windows().deleteMany({})]);
  await content()
    .collection("datasets")
    .updateOne({ _id: "map-layer-sets" as never }, { $push: { "data.layerSets": { $each: [movedTo(DAYS, festivalNamed(SPRING, "spring_")), movedTo(DAYS, festivalNamed(AUTUMN, "autumn_"))] } } as never });
  await places().insertMany([SPRING, AUTUMN].flatMap((festival) => toPlaceDocuments(SHEET, festival, new Date(0))) as Document[] as never[]);
});

const change = () =>
  ready({
    [`festival-places/${SPRING}`]: (sheet) => void (sheet.places = [{ ...sheet.places[0], title: { ko: "새 이름" } }, sheet.places[1], bar("d", 4)]),
    "taxi-place/hssc": (place) => void (place.label = "명륜"),
  });

describe("a change over several documents and databases", () => {
  const [BEFORE, AFTER] = [
    { titles: ["주점 a", "주점 b", "주점 c"], label: "인사캠", changes: 0 },
    { titles: ["새 이름", "주점 b", "주점 d"], label: "명륜", changes: 1 },
  ];
  const now = async () => ({ titles: await titlesOf(SPRING), label: await labelOf("hssc"), changes: (await logged()).length });

  it("is stored whole or not at all when the program is killed at any of its writes, and the same command stores it afterwards", async () => {
    const words = await change();
    const admin = cli.client.db("admin");
    const steps: Command[] = [
      FIRST_WRITE,
      { command: "delete", namespace: "eventmap.places" },
      { command: "update", namespace: "eventmap.places" },
      { command: "insert", namespace: "eventmap.places" },
      { command: "update", namespace: "content.datasets" },
    ];

    const left: unknown[] = [];
    for (const step of steps) {
      await whileHeldAt(cli, [words], step, async ([running]) => running!.kill());
      await admin.command({ killAllSessions: [] });
      left.push(await now());
    }
    await admin.command({ setParameter: 1, transactionLifetimeLimitSeconds: 1 });
    await whileHeldAt(cli, [words], { command: "update", namespace: "content.datasets" }, async ([running]) => running!.kill());
    const repeated = await run(...words);
    await admin.command({ setParameter: 1, transactionLifetimeLimitSeconds: 60 });

    expect(left).toEqual(steps.map(() => BEFORE));
    expect(repeated).toMatchObject({ code: 0, out: expect.stringContaining("change 1") });
    expect(await now()).toEqual(AFTER);
  });

  it("is stored once when the answer to its commit is lost, and points to the history when none ever comes", async () => {
    const words = await change();

    const silent = await runFailing(cli, words, { command: "commitTransaction", failure: { closeConnection: true } });
    const nothing = await now();
    await cli.client.db("admin").command({ killAllSessions: [] });
    const lost = await runFailing(cli, words, { command: "commitTransaction", failure: { writeConcernError: { code: 91, errmsg: "shutdown in progress" } } });

    expect(silent).toMatchObject({ code: 2, out: "", err: expect.stringMatching(/^FAILED .*The change may have been stored\.\nnext .* history\n$/) });
    expect(nothing).toEqual(BEFORE);
    expect(lost).toMatchObject({ code: 0, out: expect.stringContaining("change 1") });
    expect(await now()).toEqual(AFTER);
    expect((await datasetOf("taxi-pool-places")).revision).toBe(2);
  });

  it("is refused whole when the database refuses one of its documents, or the login lacks one right", async () => {
    const words = await change();
    await content().command({ collMod: "datasets", validator: { $or: [{ _id: { $ne: "taxi-pool-places" } }, { revision: { $lt: 2 } }] } });
    const refused = await run(...words);
    await content().command({ collMod: "datasets", validator: {} });
    const admin = cli.client.db("admin");
    const everywhere = { resource: { db: "", collection: "" }, actions: ["find", "insert", "update"] };
    await admin.command({ createRole: "noDelete", privileges: [everywhere], roles: [] });
    await admin.command({ createUser: "nodelete", pwd: LOGIN.password, roles: ["noDelete"] });
    const denied = await cli.checkout.run(words, { ...cli.env, MONGO_URL: cli.env.MONGO_URL!.replace(LOGIN.user, "nodelete") });

    expect(refused).toMatchObject({ code: 1, out: "", err: expect.stringMatching(/^REFUSED {2}the database refuses what this change would store \(MongoServerError 121\).*Nothing was written\.\n$/) });
    expect(denied).toMatchObject({ code: 1, out: "", err: expect.stringMatching(/^REFUSED .*login.*may not.*Nothing was written\.\n$/) });
    expect(await now()).toEqual(BEFORE);
  });
});

describe("the preview of places", () => {
  it("refuses a place whose document another festival holds, stored before or by the same change", async () => {
    const [short, long] = ["spring", "spring-2099-x"];
    await content()
      .collection("datasets")
      .updateOne({ _id: "map-layer-sets" as never }, { $push: { "data.layerSets": { $each: [movedTo(DAYS, festivalNamed(short, "s_")), movedTo(DAYS, festivalNamed(long, "x_"))] } } as never });
    const sheet = (id: string) => () => ({ campus: "nsc", places: [bar(id, 1)] });

    const refusal = (changes: Parameters<typeof ready>[0]) => ready(changes).catch((error: { details: unknown }) => error.details);
    const before = await refusal({ "festival-places/spring": sheet("2099-c") });
    const together = await refusal({ "festival-places/spring": sheet("2099-x-y"), [`festival-places/${long}`]: sheet("y") });

    expect(before).toMatchObject({ problems: [{ message: `would be stored as spring-2099-c, which festival-places/${SPRING} holds: give it another id` }] });
    expect(together).toMatchObject({ problems: [{ message: "would be stored as spring-2099-x-y, as festival-places/spring would: give one of them another id" }] });
  });
});

describe("two agents that confirm at the same moment, each after a preview that was right", () => {
  const LINK = { kind: "miniapp", id: "quiz" };
  const QUIZ = { entry: { id: "quiz", name: "퀴즈", order: 99, homeLogo: { kind: "emoji", emoji: "❓" } }, detail: { version: 1, id: "quiz", startUrl: "https://quiz.example.org/", verified: true, relatedLinks: [] } };
  const storeQuiz = async (): Promise<unknown> =>
    content()
      .collection("datasets")
      .updateOne({ _id: "miniapps" as never }, { $push: { "data.index.miniApps": QUIZ.entry } as never, $set: { "data.details.quiz": QUIZ.detail } });

  it.each<[string, () => Promise<string[][]>, RegExp]>([
    ["open the windows of two festivals on the same days", async () => [await ready({ [`festival-window/${SPRING}`]: openAllDays }), await ready({ [`festival-window/${AUTUMN}`]: openAllDays })], /overlaps festival-window\//],
    ["take a festival's places away and open its window", async () => [await readyToRemove(`festival-places/${SPRING}`), await ready({ [`festival-window/${SPRING}`]: openAllDays })], /window is still on|there is no festival-places/],
    [
      "take a mini app away and link it from the home tab",
      async () => {
        await storeQuiz();
        return [await readyToRemove("mini-app/quiz"), await ready({ "home-sections": (home) => void home.sections.find((each: Doc) => each.type === "tile_grid").tiles.push(LINK) })];
      },
      /quiz/,
    ],
    ["rename two places of one festival", async () => [await ready({ [`festival-places/${SPRING}`]: renamePlace(0, "A") }), await ready({ [`festival-places/${SPRING}`]: renamePlace(1, "B") })], /change 1 replaced it after you ran edit/],
  ])("to %s: one is stored, the other refused by what the first one left", async (_what, prepare, why) => {
    const ran = await whileHeldAt(cli, await prepare(), FIRST_WRITE);
    const [stored, refused] = [...ran].sort((a, b) => a.code - b.code) as [Ran, Ran];

    expect(stored).toMatchObject({ code: 0, out: expect.stringMatching(/^STORED .*change 1:/) });
    expect(refused).toMatchObject({ code: 1, out: "", err: expect.stringMatching(why) });
    expect(await logged()).toHaveLength(1);
    await expect(readyToUndo(1)).resolves.toContain("--confirm");
  });
});

describe("what a preview showed besides the values", () => {
  const overrides = () => cli.client.db(DATABASES.MONGO_DB_NAME_BUS_CAMPUS).collection("bus_overrides");
  const suspendInja = (notice: Doc) => void (notice.suspend = { from: DAY1, until: DAY3 });
  const storeException = async (): Promise<void> =>
    void (await overrides().insertOne({ serviceId: "campus-inja", date: DAYS[1], type: "noService", label: null, notices: [{ style: "warning", text: "폭설" }], trips: [], createdAt: new Date(0), updatedAt: new Date(0) }));
  afterEach(() => overrides().deleteMany({ date: DAYS[1] }));

  it.each<[string, string, Fill, string, Fill]>([
    ["a warning that only now is true", "shuttle-notice/campus-inja", suspendInja, "stop/jeongja-exit3", (stop) => void (stop.name.en = "Theirs")],
    ["another place in its list", "taxi-place/bbb", (place) => void (place.label = "나"), "taxi-place/aaa", (place) => void (place.label = "가")],
  ])("%s refuses the code, before the store and while it waits to store", async (_what, thing, fill, theirThing, theirFill) => {
    const [words, theirs] = [await ready({ [thing]: fill }), await ready({ [theirThing]: theirFill })];

    const storeTheirs = async (): Promise<number> => {
      await storeException();
      return cli.storeBefore(Promise.resolve(theirs));
    };
    const [overtaken] = await whileHeldAt(cli, [words], FIRST_WRITE, storeTheirs, 3000);
    const late = await run(...words);

    for (const refused of [overtaken, late]) expect(refused).toMatchObject({ code: 1, out: "", err: expect.stringMatching(/^REFUSED .*no longer fits.*Nothing was written\.\nnext .* apply \S+\n$/) });
    expect((await logged()).map(({ things }) => things.map((each: Doc) => each.thing))).toEqual([[theirThing]]);
  });
});

describe("a change that is stored, whatever fails after its commit", () => {
  const folderOf = (words: string[]): string => cli.checkout.file(`.data/edits/${words[1]}`);

  it("is told with its number when the folder of its edit is gone by then", async () => {
    const words = await change();
    const [stored] = await whileHeldAt(cli, [words], { command: "commitTransaction" }, async () => fs.rmSync(folderOf(words), { recursive: true }));
    const second = await ready({ "stop/jeongja-exit3": (stop) => void (stop.name.en = "Second") });
    const [asJson] = await whileHeldAt(cli, [[...second, "--json"]], { command: "commitTransaction" }, async () => fs.rmSync(folderOf(second), { recursive: true }));

    expect(stored).toMatchObject({ code: 0, err: "", out: expect.stringMatching(/^STORED .*change 1:[\s\S]*^warning .*marked/m) });
    expect(asJson).toMatchObject({ code: 0, err: "" });
    expect(JSON.parse(asJson!.out)).toMatchObject({ answer: "stored", change: 2 });
  });

  it("is told on stderr when stdout takes nothing", async () => {
    const words = await change();
    const unwritable = fs.openSync("/dev/null", "r");

    const { status, stderr } = spawnSync(cli.checkout.file("bin/skkuverse-server"), words, { env: { ...process.env, NODE_OPTIONS: "", ...cli.env }, stdio: ["ignore", unwritable, "pipe"], encoding: "utf8" });
    fs.closeSync(unwritable);

    expect(await logged()).toHaveLength(1);
    expect(stderr).toMatch(/^STORED .*change 1:/);
    expect(stderr).not.toContain("Nothing was written");
    expect(status).toBe(0);
  });
});

describe("a write from outside the CLI between what a change reads and what it writes", () => {
  const nameStop = (id: string, en: string): Promise<unknown> =>
    content()
      .collection("datasets")
      .updateOne({ _id: "bus-stops" as never }, { $set: { "data.stops.$[stop].name.en": en }, $inc: { revision: 1 } }, { arrayFilters: [{ "stop.id": id }] });
  const renameTo = (en: string) => (stop: Doc) => void (stop.name.en = en);

  it("refuses the change when it touched the same thing, and says that no change of the CLI did", async () => {
    const words = await ready({ "stop/jeongja-exit3": renameTo("Mine") });

    const [refused] = await whileHeldAt(cli, [words], FIRST_WRITE, () => nameStop("jeongja-exit3", "Theirs"));

    expect(refused).toMatchObject({ code: 1, out: "", err: expect.stringMatching(/^REFUSED {2}stop\/jeongja-exit3 {2}something other than this CLI replaced it/) });
    expect((await stopOf("jeongja-exit3")).name.en).toBe("Theirs");
    expect(await logged()).toEqual([]);
  });

  it("is kept beside the change when it touched another thing of the same document", async () => {
    const words = await ready({ "stop/jeongja-exit3": renameTo("Mine") });

    const [stored] = await whileHeldAt(cli, [words], FIRST_WRITE, () => nameStop("jeongja-exit2", "Theirs"));

    expect(stored).toMatchObject({ code: 0, err: "" });
    expect([(await stopOf("jeongja-exit3")).name.en, (await stopOf("jeongja-exit2")).name.en]).toEqual(["Mine", "Theirs"]);
    expect((await datasetOf("bus-stops")).revision).toBe(3);
  });

  it("refuses the change of a document in a plain collection", async () => {
    await windows().insertOne({ _id: SPRING as never, activeFrom: new Date(`${DAY1}T00:00:00Z`), activeUntil: new Date(`${DAY3}T00:00:00Z`), enabled: true, updatedAt: new Date(0) });
    const words = await ready({ [`festival-window/${SPRING}`]: (window) => void (window.enabled = false) });

    const [refused] = await whileHeldAt(cli, [words], FIRST_WRITE, () => windows().updateOne({ _id: SPRING as never }, { $set: { activeUntil: new Date(`${DAY3}T01:00:00Z`) } }));

    expect(refused).toMatchObject({ code: 1, err: expect.stringContaining("something other than this CLI replaced it") });
    expect(await windows().findOne({ _id: SPRING as never })).toMatchObject({ enabled: true, activeUntil: new Date(`${DAY3}T01:00:00Z`) });
  });
});
