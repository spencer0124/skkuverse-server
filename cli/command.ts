import { Command, Flags, type Interfaces } from "@oclif/core";
import { MongoClient } from "mongodb";
import { State } from "./engine/state";
import type { Interruption } from "./interruption";
import { type Answer, refuse } from "./output/answer";
import { printAnswer } from "./output/print";
import { holdsConnectionString } from "./output/redact";
import type { Session } from "./session";

const SERVER_SELECTION_TIMEOUT_MS = 10_000;
const SOCKET_TIMEOUT_MS = 40_000;

/** oclif builds a new Config for each command from the options of the first, so the session travels in them. */
export interface SessionOptions {
  session: Session & { interruption: Interruption };
}

export type Input<C extends typeof Command> = {
  words: string[];
  args: Interfaces.InferredArgs<C["args"]>;
  flags: Interfaces.InferredFlags<(typeof DataCommand)["baseFlags"] & C["flags"]>;
};

export const writeFlags = {
  confirm: Flags.string({ description: "Store the change whose preview printed this code", helpValue: "<code>" }),
  note: Flags.string({ description: "Why, for whoever reads the history", helpValue: '"<why>"' }),
};

function clientFor(url: string | undefined): MongoClient {
  if (!url) throw refuse({ why: "MONGO_URL is not set, so there is no database to ask; maintainers run `npm run env:pull` in the checkout" });
  try {
    return new MongoClient(url, { serverSelectionTimeoutMS: SERVER_SELECTION_TIMEOUT_MS, socketTimeoutMS: SOCKET_TIMEOUT_MS });
  } catch {
    throw refuse({ why: "MONGO_URL is no usable connection string" });
  }
}

export abstract class DataCommand<C extends typeof Command> extends Command {
  static override baseFlags = {
    dev: Flags.boolean({ description: "Use the development database, and the rules of this checkout instead of the live server's" }),
    json: Flags.boolean({ description: "Print the same answer as JSON" }),
  };

  protected abstract answer(input: Input<C>, state: State): Promise<Answer>;

  override async run(): Promise<void> {
    const { session } = this.config.options as unknown as SessionOptions;
    const command = this.ctor as unknown as C;
    // For a word that is missing, oclif would take what stdin holds, such as the rest of the list a loop reads.
    const givenArgs = Object.fromEntries(Object.entries(command.args).map(([name, arg]) => [name, { ...arg, ignoreStdin: true }]));
    const { args, flags, argv } = await this.parse({ args: givenArgs, flags: command.flags, baseFlags: command.baseFlags, strict: command.strict });
    if (argv.some((word) => holdsConnectionString(String(word)))) throw refuse({ why: "a connection string stands where a thing, an edit or a text belongs, and is not repeated here" });
    const isDevelopment = (flags as { dev?: boolean }).dev === true;
    if (isDevelopment !== (session.target === "development")) throw refuse({ why: "write --dev as a word of its own, so that nobody takes one database for the other" });
    const { interruption } = session;
    const client = clientFor(session.env.MONGO_URL);
    interruption.listen();
    try {
      printAnswer(session, await interruption.unlessHandedOver(this.answer({ args, flags, words: argv } as Input<C>, new State(session, client))));
    } finally {
      if (interruption.stop === null) await client.close();
    }
  }
}
