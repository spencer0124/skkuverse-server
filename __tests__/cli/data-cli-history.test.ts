import fs from "node:fs";
import { type Ran } from "../helpers/cli/checkout";
import { DataCli, LOGIN, confirming, next, type Doc } from "../helpers/cli/data-cli";
import { DATABASES } from "../helpers/cli/stored-data";

const PARALLEL_RUNS = 20;
const SLOW_TEST_MS = 120_000;

const cli = DataCli.forThisFile();
const { run, content, datasetOf, stopOf, logged, edit, rename, store } = cli;

describe("bin/skkuverse-server: several agents at once", () => {
  it("stores two edits of different stops, though both were opened on the same revision", async () => {
    const [first, second] = [await rename("jeongja-exit3", "One"), await rename("jeongja-exit2", "Two")];

    const results = [await store(first), await store(second)];

    expect(results.map((each) => each.code)).toEqual([0, 0]);
    expect([(await stopOf("jeongja-exit3")).name.en, (await stopOf("jeongja-exit2")).name.en]).toEqual(["One", "Two"]);
  });

  it("refuses the second edit of the same stop, naming the first one's change and showing both", async () => {
    const [first, second] = [await rename("jeongja-exit3", "One"), await rename("jeongja-exit3", "Two")];
    await store(first, "the first agent's reason");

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

  it(
    `stores ${PARALLEL_RUNS} confirmed edits of one document started at the same moment, each under its own number`,
    async () => {
      const ids = ((await datasetOf("bus-stops")).data.stops as Doc[]).slice(0, PARALLEL_RUNS).map((stop) => stop.id as string);
      const edits = await Promise.all(ids.map((id) => rename(id, `Renamed ${id}`)));
      const previews = await Promise.all(edits.map((edited) => run("apply", edited)));

      const results = await Promise.all(previews.map((preview) => run(...confirming(preview))));

      expect(results.filter((each) => each.code !== 0)).toEqual([]);
      const after = await datasetOf("bus-stops");
      expect(ids.filter((id) => after.data.stops.find((stop: Doc) => stop.id === id).name.en !== `Renamed ${id}`)).toEqual([]);
      expect(after.revision).toBe(1 + PARALLEL_RUNS);
      expect((await logged()).map((change) => [change._id, change.state])).toEqual(ids.map((_, i) => [i + 1, "stored"]));
    },
    SLOW_TEST_MS,
  );
});

describe("bin/skkuverse-server: history and undo", () => {
  it("puts back what a change replaced, as a new change, and shows both", async () => {
    const before = await stopOf("jeongja-exit3");
    await store(await rename("jeongja-exit3", "One"), "a typo");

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
    await store(await rename("jeongja-exit3", "One"));
    await store(await rename("jeongja-exit2", "Elsewhere"));
    await store(await rename("jeongja-exit3", "Two"), "the later change");

    const [refused, other] = [await run("undo", "1"), await run("undo", "2")];

    expect(refused).toMatchObject({ code: 1, err: expect.stringMatching(/^REFUSED {2}stop\/jeongja-exit3 {2}change 3/) });
    expect(refused.err).toContain("the later change");
    expect(next(refused)).toEqual(["undo", "3"]);
    expect(other.code).toBe(0);
  });

  it("undoes the adding and the removing of a thing", async () => {
    await store(
      await edit("taxi-place/library", (place) => {
        place.label = "도서관";
      }),
    );
    const removal = await run(...confirming(await run("undo", "1")));
    const [, second] = [await run(...confirming(await run("remove", "taxi-place/hssc"))), await run("undo", "3")];

    expect(removal.code).toBe(0);
    expect(second.out).toContain("taxi-place/hssc  (new)");
    expect((await datasetOf("taxi-pool-places")).data.places.map((place: Doc) => place.id)).not.toContain("library");
  });

  it("shows a write that stopped before the data, which can be repeated", async () => {
    const edited = await rename("jeongja-exit3", "One");
    const preview = await run("apply", edited);
    await content().command({ collMod: "datasets", validator: { revision: { $lt: 0 } }, validationLevel: "strict" });

    const stopped = await run(...confirming(preview, "stopped"));
    const history = await run("history");
    await content().command({ collMod: "datasets", validator: {} });
    const repeated = await store(edited, "again");

    expect(stopped).toMatchObject({ code: 2, out: "", err: expect.stringMatching(/^FAILED {2}change 1 stopped on the way/) });
    expect(next(stopped)[0]).toBe("history");
    expect(history.out).toMatch(/^change 1 .*STOPPED ON THE WAY.*nothing of it was stored/m);
    expect(repeated).toMatchObject({ code: 0, out: expect.stringContaining("change 2") });
    expect((await stopOf("jeongja-exit3")).name.en).toBe("One");
  });

  it("shows a write that stopped after the first of two datasets, which can be undone", async () => {
    const opened = next(await run("edit", "stop/jeongja-exit3", "taxi-place/hssc"))[1]!;
    const at = (file: string): string => cli.checkout.file(`.data/edits/${opened}/${file}.json`);
    fs.writeFileSync(at("stop/jeongja-exit3"), fs.readFileSync(at("stop/jeongja-exit3"), "utf8").replace("Jeongja Stn. Exit 3", "One"));
    fs.writeFileSync(at("taxi-place/hssc"), JSON.stringify({ id: "hssc", label: "명륜" }));
    const preview = await run("apply", opened);
    await content().command({ collMod: "datasets", validator: { $or: [{ _id: { $ne: "taxi-pool-places" } }, { revision: { $lt: 2 } }] } });

    const stopped = await run(...confirming(preview));
    const history = await run("history");
    await content().command({ collMod: "datasets", validator: {} });
    const undone = await run(...confirming(await run("undo", "1")));

    expect(stopped.code).toBe(2);
    expect(history.out).toMatch(/^change 1 .*only part of it was stored/m);
    expect(history.out).toMatch(/stop\/jeongja-exit3 {2}stored/);
    expect(history.out).toMatch(/taxi-place\/hssc {2}NOT stored/);
    expect(undone.code).toBe(0);
    expect((await stopOf("jeongja-exit3")).name.en).toBe("Jeongja Stn. Exit 3");
  });

  it("counts a write as stored when only the last note about it is missing", async () => {
    await store(await rename("jeongja-exit3", "One"));
    await content().collection("data_changes").updateOne({ _id: 1 as never }, { $set: { state: "writing" } });
    await store(await rename("jeongja-exit3", "Two"));

    const history = await run("history", "stop/jeongja-exit3");

    expect(history.out).not.toContain("STOPPED");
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

  it("needs only find, insert and update to store and undo, and leaves the log no index but its own _id", async () => {
    const limited = await loginThatMay({ data_changes: ["find", "insert", "update"], datasets: ["find", "insert", "update"], dataset_parts: ["find", "insert", "update"] });
    const as = (...args: string[]): Promise<Ran> => cli.checkout.run(args, limited);
    const edited = await rename("jeongja-exit3", "One");

    const stored = await as(...confirming(await as("apply", edited)));
    const undone = await as(...confirming(await as("undo", "1")));

    expect([stored, undone].map((each) => [each.code, each.err])).toEqual([[0, ""], [0, ""]]);
    expect((await content().collection("data_changes").indexes()).map((index) => index.name)).toEqual(["_id_"]);
  });

  it("refuses a write its login has no right to, stores nothing, and proposes no second try", async () => {
    const limited = await loginThatMay({ data_changes: ["find", "insert", "update"] });
    const preview = await cli.checkout.run(["apply", await rename("jeongja-exit3", "One")], limited);

    const denied = await cli.checkout.run(confirming(preview), limited);

    expect(denied).toMatchObject({ code: 1, out: "", err: expect.stringMatching(/^REFUSED .*login.*may not.*Nothing was written\.\n$/) });
    expect((await datasetOf("bus-stops")).revision).toBe(1);
    expect((await logged()).map((change) => change.state)).toEqual(["refused"]);
  });
});
