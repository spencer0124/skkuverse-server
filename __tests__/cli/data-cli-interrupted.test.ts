import { DataCli, type Doc } from "../helpers/cli/data-cli";
import type { Ran } from "../helpers/cli/checkout";
import { type Command, whileHeldAt } from "../helpers/cli/held-commands";

const cli = DataCli.forThisFile();
const { content, stopOf, logged, ready, run } = cli;

const SIGNALS = ["SIGTERM", "SIGINT", "SIGHUP"] as const;
const LOG_ENTRY: Command = { command: "insert", namespace: "content.data_changes" };
/** Far below the minute after which the database gives up a transaction nobody ended. */
const SOON_MS = 20_000;
/** Before a stopped command gives up on the answer to its commit. */
const ANSWERED_AFTER_MS = 600;

const renameTo = (en: string) => (stop: Doc) => void (stop.name.en = en);
const nameNow = async (): Promise<string> => (await stopOf("jeongja-exit3")).name.en;

const signalledAt = async (words: string[], at: Command, signal: NodeJS.Signals, holdMs?: number): Promise<Ran> => (await whileHeldAt(cli, [words], at, async ([running]) => running!.kill(signal), holdMs))[0]!;

describe("a command that a signal stops", () => {
  it.each(SIGNALS)("%s: says that nothing is stored before the commit, and holds nobody up", async (signal) => {
    const [mine, theirs] = [await ready({ "stop/jeongja-exit3": renameTo("Mine") }), await ready({ "taxi-place/hssc": (place) => void (place.label = "명륜") })];
    const before = await nameNow();

    const stopped = await signalledAt(mine, LOG_ENTRY, signal);
    const startedAt = Date.now();
    const next = await run(...theirs);

    expect(stopped).toEqual({ code: 2, out: "", err: `FAILED  it was stopped by ${signal}. Nothing was written.\n` });
    expect(await nameNow()).toBe(before);
    expect(next).toMatchObject({ code: 0, out: expect.stringContaining("change 1") });
    expect(Date.now() - startedAt).toBeLessThan(SOON_MS);
  });

  it("looks up what became of the commit once that was sent, and tells it", async () => {
    const words = await ready({ "stop/jeongja-exit3": renameTo("Mine") });

    const stored = await signalledAt(words, { command: "commitTransaction" }, "SIGTERM", ANSWERED_AFTER_MS);

    expect(stored).toMatchObject({ code: 0, err: "", out: expect.stringMatching(/^STORED .*change 1:/) });
    expect(await logged()).toHaveLength(1);
    expect(await nameNow()).toBe("Mine");
  });

  it("does not claim either when the commit stays unanswered", async () => {
    const words = await ready({ "stop/jeongja-exit3": renameTo("Mine") });
    const HELD_MS = 12_000;

    const { count } = (await cli.client.db("admin").command({ configureFailPoint: "failCommand", mode: "alwaysOn", data: { failCommands: ["commitTransaction"], appName: "victim", blockConnection: true, blockTimeMS: HELD_MS } })) as unknown as { count: number };
    const running = cli.checkout.start(words, { ...cli.env, MONGO_URL: `${cli.env.MONGO_URL}&appName=victim` });
    await cli.client.db("admin").command({ waitForFailPoint: "failCommand", timesEntered: count + 1, maxTimeMS: 30_000 });
    running.kill("SIGTERM");
    const unknown = await running.done;
    await cli.client.db("admin").command({ configureFailPoint: "failCommand", mode: "off" });

    expect(unknown).toMatchObject({ code: 2, out: "", err: expect.stringMatching(/^FAILED {2}it was stopped by SIGTERM while the change was stored.*The change may have been stored\.\nnext .* history\n$/) });
  });

  it("ends at once, with nothing written, when it only reads", async () => {
    const stopped = await signalledAt(["list", "stop"], { command: "find", namespace: "content.datasets" }, "SIGINT", 5_000);

    expect(stopped).toEqual({ code: 2, out: "", err: "FAILED  it was stopped by SIGINT. Nothing was written.\n" });
    expect(await content().collection("data_changes").countDocuments()).toBe(0);
  });
});
