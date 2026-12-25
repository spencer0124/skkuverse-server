import type { Document } from "mongodb";
import { DATABASES } from "../helpers/cli/checkout";
import { confirming, DataCli, MEDIA, next, type Doc } from "../helpers/cli/data-cli";
import { festivalDaysFromToday, festivalNamed, movedTo } from "../helpers/cli/festival-world";
import { type Sheet, toPlaceDocuments } from "../../cli/kinds/festival-place";

const GONE_HOST = `${MEDIA}/unreachable.webp`;

const cli = DataCli.forThisFile({ outside: { [GONE_HOST]: { isSilent: true } } });
const { run, content, datasetOf, ready, readyToRemove, readyToUndo, storeBefore } = cli;

const DAYS = festivalDaysFromToday(30);
const [DAY1, , DAY3] = DAYS;
const SPRING = "spring-2099";

const eventmap = () => cli.client.db(DATABASES.MONGO_EVENTMAP_DB_NAME);
const windows = () => eventmap().collection("activations");
const taxiIds = async (): Promise<string[]> => ((await datasetOf("taxi-pool-places")).data.places as Doc[]).map(({ id }) => id as string);
const miniAppIds = async (): Promise<string[]> => ((await datasetOf("miniapps")).data.index.miniApps as Doc[]).map(({ id }) => id as string);

const bar = (id: string, i: number, category = "bar") => ({ id, category, title: { ko: `주점 ${id}` }, lat: 37.295 + i / 10_000, lng: 126.971, hours: [{ startAt: `${DAY1}T18:00:00+09:00`, endAt: `${DAY1}T23:00:00+09:00` }], order: i });

async function storeSpring(): Promise<void> {
  await content()
    .collection("datasets")
    .updateOne({ _id: "map-layer-sets" as never }, { $push: { "data.layerSets": movedTo(DAYS, festivalNamed(SPRING, "spring_")) } as never });
  await eventmap().collection("places").insertMany(toPlaceDocuments({ campus: "nsc", places: [bar("a", 1)] } as Sheet, SPRING, new Date(0)) as Document[] as never[]);
}

beforeEach(async () => {
  await Promise.all(["places", "activations"].map((name) => eventmap().collection(name).deleteMany({})));
});

describe("an undo", () => {
  it("puts a removed thing back in its place in the list, also after the list changed around it", async () => {
    const [places, apps] = [await taxiIds(), await miniAppIds()];
    await storeBefore(readyToRemove(`taxi-place/${places[1]}`));
    await storeBefore(ready({ "taxi-place/library": (place) => void (place.label = "도서관") }));
    await storeBefore(readyToRemove("mini-app/hssc"));

    const [place, app] = [await run("undo", "1"), await run("undo", "3")];
    await run(...confirming(place));
    await run(...confirming(app));

    expect(place.out).toContain(`taxi-place/${places[1]}  (new)  in its list after ${places[0]}, before ${places[2]}`);
    expect(await taxiIds()).toEqual([...places, "library"]);
    expect(await miniAppIds()).toEqual(apps);
  });

  it("names the change that added a place, not something else, when the order it would put back moved", async () => {
    await storeBefore(ready({ "taxi-place-order": (ids) => [...(ids as unknown as string[])].reverse() }));
    await storeBefore(ready({ "taxi-place/library": (place) => void (place.label = "도서관") }));

    const undo = await run("undo", "1");
    const history = await run("history", "taxi-place-order");

    expect(undo).toMatchObject({ code: 1, err: expect.stringMatching(/^REFUSED {2}taxi-place-order {2}change 2 replaced it after change 1\./) });
    expect(next(undo)).toEqual(["undo", "2"]);
    expect(history.out.match(/^change \d+/gm)).toEqual(["change 2", "change 1"]);
  });

  it("is refused for what an edit would be refused for, and names what stays when it goes through", async () => {
    await storeSpring();
    const category = (festival: Doc): Doc => festival.itemDefaults.byCategory;
    await storeBefore(ready({ [`festival/${SPRING}`]: (festival) => void (category(festival).market = { ...category(festival).food }) }));
    await storeBefore(ready({ [`festival-places/${SPRING}`]: (sheet) => void sheet.places.push(bar("m", 5, "market")) }));
    await storeBefore(ready({ [`festival/${SPRING}`]: (festival) => void (festival.name.ko = "봄") }));

    const blocked = await run("undo", "1");
    const renamed = await run("undo", "3");
    await storeBefore(readyToUndo(3));
    const misfit = await run("undo", "1");

    expect(blocked.err).toContain("change 3 replaced it after change 1");
    expect(renamed).toMatchObject({ code: 0, err: "" });
    expect(misfit).toMatchObject({ code: 1, err: expect.stringContaining(`festival-places/${SPRING} would no longer fit: places[m].category`) });
  });

  it("names the later changes to undo first, and leaves out those that do not matter or were undone", async () => {
    await storeSpring();
    const addPlace = (id: string, i: number) => (sheet: Doc) => void sheet.places.push(bar(id, i, "market"));
    await storeBefore(ready({ [`festival/${SPRING}`]: ({ itemDefaults }) => void (itemDefaults.byCategory.market = { ...itemDefaults.byCategory.food }) }));
    await storeBefore(ready({ [`festival-places/${SPRING}`]: addPlace("m", 5) }));
    await storeBefore(ready({ "stop/jeongja-exit3": (stop) => void (stop.name.en = "Third") }));
    await storeBefore(ready({ [`festival-places/${SPRING}`]: addPlace("n", 6) }));
    await storeBefore(ready({ [`festival-places/${SPRING}`]: addPlace("o", 7) }));
    await storeBefore(readyToUndo(5));

    const refused = await run("undo", "1");
    const [first] = [next(refused)];
    for (const change of [4, 2]) await storeBefore(readyToUndo(change));

    expect(refused).toMatchObject({ code: 1, out: "", err: expect.stringMatching(/^REFUSED .*; undo change 4, then change 2 first\. Nothing was written\.$/m) });
    expect(first).toEqual(["undo", "4"]);
    await expect(readyToUndo(1)).resolves.toContain("--confirm");
  });

  it("refuses the layer ids another festival took meanwhile", async () => {
    await content()
      .collection("datasets")
      .updateOne({ _id: "map-layer-sets" as never }, { $push: { "data.layerSets": movedTo(DAYS, festivalNamed(SPRING, "spring_")) } as never });
    await storeBefore(readyToRemove(`festival/${SPRING}`));
    await content()
      .collection("datasets")
      .updateOne({ _id: "map-layer-sets" as never }, { $push: { "data.layerSets": movedTo(DAYS, festivalNamed("other", "spring_")) } as never, $inc: { revision: 1 } });

    const refused = await run("undo", "1");

    expect(refused).toMatchObject({ code: 1, out: "", err: expect.stringContaining('"spring_bar" is also in festival/other') });
  });

  it("keeps the fields of a document that the CLI does not show, and brings them back with a document it deleted", async () => {
    await storeSpring();
    const memo = async (): Promise<unknown> => (await windows().findOne({ _id: SPRING as never }))?.memo;
    await windows().insertOne({ _id: SPRING as never, enabled: false, activeFrom: null, activeUntil: null, memo: "ask the council first", updatedAt: new Date(0) });
    await storeBefore(ready({ [`festival-window/${SPRING}`]: (window) => void Object.assign(window, { enabled: true, from: `${DAY1}T06:00:00+09:00`, until: `${DAY3}T06:00:00+09:00` }) }));
    const kept = await memo();

    const removal = await run("remove", `festival-window/${SPRING}`);
    await run(...confirming(removal));
    const undo = await run("undo", "2");
    await run(...confirming(undo));

    expect(kept).toBe("ask the council first");
    expect(removal.out).toMatch(/^warning {2}festival-window\/spring-2099 {2}the stored document spring-2099 also holds memo/m);
    expect(await windows().findOne({ _id: SPRING as never })).toMatchObject({ enabled: true, memo: "ask the council first" });
  });

  it("puts a window back that is over by now, and says what stays of the same name", async () => {
    await storeSpring();
    await windows().insertOne({ _id: SPRING as never, enabled: true, activeFrom: new Date("2026-05-01T00:00:00Z"), activeUntil: new Date("2026-05-03T00:00:00Z"), updatedAt: new Date(0) });
    await storeBefore(readyToRemove(`festival-window/${SPRING}`));
    await storeBefore(ready({ [`festival-places/${SPRING}`]: (sheet) => void (sheet.places[0].title.ko = "새 이름") }));

    const undo = await run("undo", "1");

    expect(undo).toMatchObject({ code: 0, err: "", out: expect.stringContaining('+ until  "2026-05-03T09:00:00+09:00"') });
    expect(undo.out).toMatch(/^stays as it is {2}festival-places\/spring-2099, changed since by change 2$/m);
  });

  it("waits for no other host, and says what it could not check", async () => {
    const banner = { type: "image", id: "notice", imageUrl: GONE_HOST, alt: { ko: "공지" } };
    await content().collection("datasets").updateOne({ _id: "home-layout" as never }, { $push: { "data.sections.0.items": banner } as never });
    await storeBefore(ready({ "home-banners": (carousel) => void carousel.items.pop() }));

    const undo = await run("undo", "1");
    const edit = await run("apply", await cli.edit("home-banners", (carousel) => void carousel.items.push(banner)));

    expect(undo).toMatchObject({ code: 0, out: expect.stringMatching(/^warning {2}home-banners {2}media\.skkuverse\.com did not answer/m) });
    expect(edit).toMatchObject({ code: 2, out: "" });
  });
});
