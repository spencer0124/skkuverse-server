import { DATABASES, type Ran } from "../helpers/cli/checkout";
import { DataCli, LOGIN, confirming, next, type Doc } from "../helpers/cli/data-cli";

const PARALLEL_RUNS = 20;

const cli = DataCli.forThisFile();
const { run, content, datasetOf, stopOf, logged, rename, store } = cli;

const storedName = (id: string, en: string, note?: string): Promise<number> => cli.storeBefore(cli.ready({ [`stop/${id}`]: (stop) => void (stop.name.en = en) }, note));

describe("bin/skkuverse-server: several agents at once", () => {
  it("stores two edits of different stops, though both were opened on the same revision", async () => {
    const [first, second] = [await rename("jeongja-exit3", "One"), await rename("jeongja-exit2", "Two")];

    const results = [await store(first), await store(second)];

    expect(results.map((each) => each.code)).toEqual([0, 0]);
    expect([(await stopOf("jeongja-exit3")).name.en, (await stopOf("jeongja-exit2")).name.en]).toEqual(["One", "Two"]);
  });

  it("refuses the second edit of the same stop, naming the first one's change and showing both", async () => {
    const [first, second] = [await rename("jeongja-exit3", "One"), await rename("jeongja-exit3", "Two")];
    await cli.storeBefore(cli.words(first, "the first agent's reason"));

    const refused = await run("apply", second);

    expect(first).not.toBe(second);
    expect(refused).toMatchObject({ code: 1, out: "" });
    expect(refused.err).toMatch(/^REFUSED {2}stop\/jeongja-exit3 {2}change 1/);
    expect(refused.err).toContain("the first agent's reason");
    expect(refused.err).toContain('-> "One"');
    expect(refused.err).toContain('-> "Two"');
    expect(next(refused)).toEqual(["edit", "stop/jeongja-exit3"]);
    expect((await stopOf("jeongja-exit3")).name.en).toBe("One");
  });

  it("refuses a confirmed code when the same stop changed after its preview", async () => {
    const [first, second] = [await rename("jeongja-exit3", "One"), await rename("jeongja-exit3", "Two")];
    const preview = await run("apply", second);
    await store(first);

    const refused = await run(...confirming(preview));

    expect(refused).toMatchObject({ code: 1, err: expect.stringContaining("change 1") });
    expect((await logged()).map((change) => change._id)).toEqual([1]);
  });

  it(`stores ${PARALLEL_RUNS} confirmed edits of one document started at the same moment, each under its own number`, async () => {
    const ids = ((await datasetOf("bus-stops")).data.stops as Doc[]).slice(0, PARALLEL_RUNS).map((stop) => stop.id as string);
    const confirmed = await Promise.all(ids.map((id) => cli.ready({ [`stop/${id}`]: (stop) => void (stop.name.en = `Renamed ${id}`) })));

    const results = await Promise.all(confirmed.map((words) => run(...words)));

    expect(results.filter((each) => each.code !== 0)).toEqual([]);
    const after = await datasetOf("bus-stops");
    expect(ids.filter((id) => after.data.stops.find((stop: Doc) => stop.id === id).name.en !== `Renamed ${id}`)).toEqual([]);
    expect(after.revision).toBe(1 + PARALLEL_RUNS);
    expect((await logged()).map((change) => change._id)).toEqual(ids.map((_, i) => i + 1));
  });
});

describe("bin/skkuverse-server: history and undo", () => {
  it("puts back what a change replaced, as a new change, and shows both", async () => {
    const before = await stopOf("jeongja-exit3");
    await storedName("jeongja-exit3", "One", "a typo");

    const preview = await run("undo", "1");
    const undone = await run(...confirming(preview, "it was right"));
    const [history, again] = [await run("history", "stop/jeongja-exit3"), await run("undo", "1")];

    expect(preview.out).toContain('~ name.en  "One" -> "Jeongja Stn. Exit 3"');
    expect(undone).toMatchObject({ code: 0, out: expect.stringContaining("change 2") });
    expect(await stopOf("jeongja-exit3")).toEqual(before);
    expect(history.out.match(/^change \d+/gm)).toEqual(["change 2", "change 1"]);
    expect(history.out).toMatch(/^change 2 .* undoes change 1$/m);
    expect(history.out).toMatch(/^change 1 .* undone by change 2$/m);
    expect(history.out).not.toMatch(/^next/m);
    expect(history.out).toContain('"a typo"');
    expect(again).toMatchObject({ code: 0, out: expect.stringContaining("nothing would change") });
  });

  it("refuses to undo a change a later one built on, and names that one", async () => {
    await storedName("jeongja-exit3", "One");
    await storedName("jeongja-exit2", "Elsewhere");
    await storedName("jeongja-exit3", "Two", "the later change");

    const [refused, other] = [await run("undo", "1"), await run("undo", "2")];

    expect(refused).toMatchObject({ code: 1, err: expect.stringMatching(/^REFUSED {2}stop\/jeongja-exit3 {2}change 3/) });
    expect(refused.err).toContain("the later change");
    expect(next(refused)).toEqual(["undo", "3"]);
    expect(other.code).toBe(0);
  });

  it("undoes the adding and the removing of a thing", async () => {
    await cli.storeBefore(cli.ready({ "taxi-place/library": (place) => void (place.label = "도서관") }));
    const removal = await run(...(await cli.readyToUndo(1)));
    const [, second] = [await cli.storeBefore(cli.readyToRemove("taxi-place/hssc")), await run("undo", "3")];

    expect(removal.code).toBe(0);
    expect(second.out).toContain("taxi-place/hssc  (new)");
    expect((await datasetOf("taxi-pool-places")).data.places.map((place: Doc) => place.id)).not.toContain("library");
  });
});

describe("bin/skkuverse-server: what its database login may do", () => {
  const LIMITED = "limitedtester";

  async function loginThatMay(actionsByCollection: Record<string, string[]>): Promise<Record<string, string>> {
    const admin = cli.client.db("admin");
    await admin.command({ dropUser: LIMITED }).catch(() => undefined);
    await admin.command({ dropRole: "limited" }).catch(() => undefined);
    const privileges = Object.entries(actionsByCollection).map(([collection, actions]) => ({ resource: { db: DATABASES.MONGO_CONTENT_DB_NAME, collection }, actions }));
    await admin.command({ createRole: "limited", privileges, roles: Object.values(DATABASES).map((db) => ({ role: "read", db })) });
    await admin.command({ createUser: LIMITED, pwd: LOGIN.password, roles: ["limited"] });
    return { ...cli.env, MONGO_URL: cli.env.MONGO_URL!.replace(LOGIN.user, LIMITED) };
  }

  it("needs only to find and insert in the log, and to update the data, to store and undo, and leaves the log no index but its own _id", async () => {
    const limited = await loginThatMay({ data_changes: ["find", "insert"], datasets: ["find", "insert", "update"], dataset_parts: ["find", "insert", "update"] });
    const as = (...args: string[]): Promise<Ran> => cli.checkout.run(args, limited);
    const edited = await rename("jeongja-exit3", "One");

    const stored = await as(...confirming(await as("apply", edited)));
    const undone = await as(...confirming(await as("undo", "1")));

    expect([stored, undone].map((each) => [each.code, each.err])).toEqual([[0, ""], [0, ""]]);
    expect((await content().collection("data_changes").indexes()).map((index) => index.name)).toEqual(["_id_"]);
  });

  it("refuses a write its login has no right to, stores nothing, and proposes no second try", async () => {
    const limited = await loginThatMay({ data_changes: ["find", "insert"] });
    const preview = await cli.checkout.run(["apply", await rename("jeongja-exit3", "One")], limited);

    const denied = await cli.checkout.run(confirming(preview), limited);

    expect(denied).toMatchObject({ code: 1, out: "", err: expect.stringMatching(/^REFUSED .*login.*may not.*Nothing was written\.\n$/) });
    expect((await datasetOf("bus-stops")).revision).toBe(1);
    expect(await logged()).toEqual([]);
  });
});
