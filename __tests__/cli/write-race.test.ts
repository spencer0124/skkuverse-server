import type { Document } from "mongodb";
import type { Json } from "../../cli/kinds/kind";
import type { ProposedThing } from "../../cli/engine/proposal";
import { DATABASES } from "../helpers/cli/checkout";
import { DataCli, type Doc } from "../helpers/cli/data-cli";

type Engine = typeof import("../../cli/engine/state") & typeof import("../../cli/engine/things") & typeof import("../../cli/engine/write");

const cli = DataCli.forThisFile();
const { content, stopOf, logged } = cli;

const NOW = new Date("2026-12-25T00:00:00Z");
const META = { by: "agent@example.com", task: "checkout", note: "why" };
const WINDOW = { _id: "eskara-2026", activeFrom: new Date("2026-10-01T00:00:00Z"), activeUntil: new Date("2026-10-03T00:00:00Z"), enabled: true, updatedAt: NOW };

/** A command that has read everything and stands right before its write, and that write. */
async function readyToStore(address: string, change: (value: Doc) => void): Promise<() => Promise<number>> {
  const { State, thingAt, store } = { ...require("../../cli/engine/state"), ...require("../../cli/engine/things"), ...require("../../cli/engine/write") } as Engine;
  const session = { argv: [], checkout: cli.checkout.dir, release: null, target: "production" as const, env: cli.env, now: NOW };
  const state = new State(session, cli.client);
  const { kind, name } = thingAt(session, address);
  const before = await state.read(kind, name);
  const after = structuredClone(before) as Doc;
  change(after);
  const thing: ProposedThing = { kind, name, before, after: after as Json };
  return () => store(state, { verb: "apply", things: [thing] }, META);
}

const renameInStore = (id: string, en: string): Promise<unknown> =>
  content()
    .collection("datasets")
    .updateOne({ _id: "bus-stops" as never }, { $set: { "data.stops.$[stop].name.en": en }, $inc: { revision: 1 } }, { arrayFilters: [{ "stop.id": id }] });

const nameIt = (en: string) => (stop: Doc) => void (stop.name.en = en);

describe("a write that another one overtakes after everything was read", () => {
  it("is refused when the other one changed the same thing, and leaves the other's value", async () => {
    const write = await readyToStore("stop/jeongja-exit3", nameIt("Mine"));
    await renameInStore("jeongja-exit3", "Theirs");

    await expect(write()).rejects.toMatchObject({ details: { answer: "refused", things: ["stop/jeongja-exit3"] } });

    expect((await stopOf("jeongja-exit3")).name.en).toBe("Theirs");
    expect((await logged()).map((change) => change.state)).toEqual(["refused"]);
  });

  it("is stored beside it when the other one changed another thing of the same document", async () => {
    const write = await readyToStore("stop/jeongja-exit3", nameIt("Mine"));
    await renameInStore("jeongja-exit2", "Theirs");

    const change = await write();

    expect(change).toBe(1);
    expect([(await stopOf("jeongja-exit3")).name.en, (await stopOf("jeongja-exit2")).name.en]).toEqual(["Mine", "Theirs"]);
    expect((await logged()).map(({ state }) => state)).toEqual(["stored"]);
  });

  it("is refused when the other one changed the same document of a plain collection", async () => {
    const windows = cli.client.db(DATABASES.MONGO_EVENTMAP_DB_NAME).collection<Document>("activations");
    await windows.insertOne(WINDOW as never);
    const write = await readyToStore("festival-window/eskara-2026", (window) => void (window.enabled = false));
    await windows.updateOne({ _id: WINDOW._id as never }, { $set: { activeUntil: new Date("2026-10-04T00:00:00Z") } });

    await expect(write()).rejects.toMatchObject({ details: { answer: "refused", things: ["festival-window/eskara-2026"] } });

    expect(await windows.findOne({ _id: WINDOW._id as never })).toMatchObject({ enabled: true, activeUntil: new Date("2026-10-04T00:00:00Z") });
  });
});
