import type { Document, MongoClient } from "mongodb";
import type { DataCli } from "./data-cli";
import type { Ran, Running } from "./checkout";

const HOLD_MS = 600;
/** On a busy machine one program starts seconds after another, and would meet a change that is stored already. */
const HOLD_TOGETHER_MS = 6_000;
const HELD_WITHIN_MS = 30_000;

/** The program whose commands a failure is meant for: MongoDB tells programs apart by the appName of their URL. */
const VICTIM = "victim";

export interface Command {
  /** Such as `insert`, `update` or `commitTransaction`. */
  command: string;
  /** Such as `content.data_changes`. */
  namespace?: string;
}

const failing = ({ command, namespace }: Command, failure: Document): Document => ({ failCommands: [command], appName: VICTIM, ...(namespace !== undefined && { namespace }), ...failure });

const failCommand = (client: MongoClient, mode: unknown, data?: Document): Promise<Document> => client.db("admin").command({ configureFailPoint: "failCommand", mode, ...(data !== undefined && { data }) });

const asVictim = ({ env }: DataCli): Record<string, string> => ({ ...env, MONGO_URL: `${env.MONGO_URL}&appName=${VICTIM}` });

/** Runs commands whose database command never works out as told. */
export async function runFailing(cli: DataCli, words: string[], { failure, ...command }: Command & { failure: Document }): Promise<Ran> {
  await failCommand(cli.client, "alwaysOn", failing(command, failure));
  try {
    return await cli.checkout.run(words, asVictim(cli));
  } finally {
    await failCommand(cli.client, "off");
  }
}

/** Starts the program once for each list of words, and hands over while every one of them waits at the same database command. */
export async function whileHeldAt(cli: DataCli, commands: string[][], at: Command, meanwhile: (running: Running[]) => Promise<unknown> = () => Promise.resolve(), holdMs = commands.length > 1 ? HOLD_TOGETHER_MS : HOLD_MS): Promise<Ran[]> {
  const { count } = (await failCommand(cli.client, "alwaysOn", failing(at, { blockConnection: true, blockTimeMS: holdMs }))) as { count: number };
  const running = commands.map((words) => cli.checkout.start(words, asVictim(cli)));
  try {
    await cli.client
      .db("admin")
      .command({ waitForFailPoint: "failCommand", timesEntered: count + commands.length, maxTimeMS: HELD_WITHIN_MS })
      .catch(async () => {
        throw new Error(`not every program was held at ${at.command}: ${JSON.stringify(await Promise.all(running.map(({ done }) => done)))}`);
      });
    await meanwhile(running);
  } finally {
    await failCommand(cli.client, "off");
  }
  return Promise.all(running.map(({ done }) => done));
}
