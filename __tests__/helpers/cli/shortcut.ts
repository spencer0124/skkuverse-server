import fs from "node:fs";
import type { MongoClient } from "mongodb";
import { type Checkout, RELEASE_TAG } from "./checkout";

type Engine = typeof import("../../../cli/engine/state") &
  typeof import("../../../cli/engine/edits") &
  typeof import("../../../cli/engine/open") &
  typeof import("../../../cli/engine/proposals") &
  typeof import("../../../cli/engine/submit") &
  typeof import("../../../cli/engine/things");
type State = import("../../../cli/engine/state").State;
type Proposal = import("../../../cli/engine/proposal").Proposal;
type Session = import("../../../cli/session").Session;

export type Doc = Record<string, any>;

/** Changes a file's value in place, or returns the object to write instead. */
export type Fill = (value: Doc) => unknown;

interface Around {
  checkout: Checkout;
  client: MongoClient;
  env: Record<string, string>;
  now?: Date;
}

/**
 * What `edit` and a preview do, in the test's own process: each saves the start of a program. The words it gives store
 * the change only if the program, run with them, comes to the same code.
 */
export class Shortcut {
  constructor(private readonly around: Around) {}

  async open(changes: Record<string, Fill>, flags: string[] = []): Promise<string> {
    const { openThings, fileOf } = this.engine();
    const state = this.state(flags);
    const { edit } = await openThings(state, Object.keys(changes));
    for (const [address, fill] of Object.entries(changes)) {
      const file = fileOf(state.session, edit, address);
      const value = JSON.parse(fs.readFileSync(file, "utf8")) as Doc;
      const given = fill(value);
      fs.writeFileSync(file, JSON.stringify(typeof given === "object" && given !== null ? given : value, null, 2));
    }
    return edit;
  }

  previewed(edited: string, note?: string, flags?: string[]): Promise<string[]> {
    const { proposeEdit, readEdit } = this.engine();
    return this.confirmed(["apply", edited], (state) => proposeEdit(state, readEdit(state.session, edited)), { note, flags });
  }

  previewedRemoval(address: string, note?: string): Promise<string[]> {
    const { proposeRemoval, thingAt } = this.engine();
    return this.confirmed(["remove", address], (state) => proposeRemoval(state, thingAt(state.session, address)), { note });
  }

  previewedUndo(change: number, note?: string): Promise<string[]> {
    return this.confirmed(["undo", String(change)], (state) => this.engine().proposeUndo(state, change), { note });
  }

  private async confirmed(words: string[], propose: (state: State) => Promise<Proposal>, { note = "why it changed", flags }: { note?: string; flags?: string[] }): Promise<string[]> {
    const answer = await this.engine().submit(this.state(flags), propose, { words, confirm: undefined, note: undefined });
    if (answer.answer !== "preview" || answer.confirm === null) throw new Error(`${words.join(" ")} would change nothing`);
    return [...words, "--confirm", answer.confirm, "--note", note];
  }

  private engine(): Engine {
    return {
      ...require("../../../cli/engine/state"),
      ...require("../../../cli/engine/edits"),
      ...require("../../../cli/engine/open"),
      ...require("../../../cli/engine/proposals"),
      ...require("../../../cli/engine/submit"),
      ...require("../../../cli/engine/things"),
    } as Engine;
  }

  private state(flags: string[] = []): State {
    const { checkout, client, env, now = new Date() } = this.around;
    const isDevelopment = flags.includes("--dev");
    const session: Session = {
      argv: [],
      checkout: checkout.dir,
      release: isDevelopment ? null : { tag: RELEASE_TAG, commit: "" },
      target: isDevelopment ? "development" : "production",
      env,
      now,
    };
    return new (this.engine().State)(session, client);
  }
}
