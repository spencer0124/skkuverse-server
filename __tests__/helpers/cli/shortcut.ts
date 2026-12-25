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
type StopDetails = import("../../../cli/output/answer").StopDetails;
type Submitted = Awaited<ReturnType<Engine["submit"]>>;
export type Preview = Extract<Submitted, { answer: "preview" }>;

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
 * What the program does, in the test's own process: each step saves the start of a program. It is for what a test needs
 * before the command it is about; that one runs the program itself.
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

  /** What the preview of `apply <edit>`, `remove <thing>` or `undo <change>` says. */
  async preview(verb: string, what: string, flags?: string[]): Promise<Preview> {
    const answer = await this.submitted(verb, what, { flags });
    if (answer.answer !== "preview") throw new Error(`${verb} ${what} stored something`);
    return answer;
  }

  /** Why a preview is refused. */
  async refusal(verb: string, what: string): Promise<StopDetails> {
    const answer = await this.submitted(verb, what, {}).catch((error: { details?: StopDetails }) => {
      if (error.details === undefined) throw error;
      return error.details;
    });
    if (answer.answer !== "refused") throw new Error(`${verb} ${what} is not refused`);
    return answer;
  }

  /** The words that store what a preview shows. */
  async previewed(verb: string, what: string, { note = "why it changed", flags }: { note?: string; flags?: string[] } = {}): Promise<string[]> {
    const answer = await this.preview(verb, what, flags);
    if (answer.confirm === null) throw new Error(`${verb} ${what} would change nothing`);
    return [verb, what, "--confirm", answer.confirm, "--note", note];
  }

  async store([verb = "", what = "", , confirm, , note]: string[]): Promise<number> {
    const answer = await this.submitted(verb, what, { confirm, note });
    if (answer.answer !== "stored") throw new Error(`${verb} ${what} stored nothing`);
    return answer.change;
  }

  private submitted(verb: string, what: string, { confirm, note, flags }: { confirm?: string; note?: string; flags?: string[] }): ReturnType<Engine["submit"]> {
    const { proposeEdit, proposeRemoval, proposeUndo, readEdit, submit, thingAt } = this.engine();
    const proposals: Record<string, (state: State) => Promise<Proposal>> = {
      apply: (state) => proposeEdit(state, readEdit(state.session, what)),
      remove: (state) => proposeRemoval(state, thingAt(state.session, what)),
      undo: (state) => proposeUndo(state, Number(what)),
    };
    return submit(this.state(flags), proposals[verb]!, { words: [verb, what], confirm, note });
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
