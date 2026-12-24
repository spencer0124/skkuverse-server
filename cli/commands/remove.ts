import { Args } from "@oclif/core";
import { DataCommand, type Input, writeFlags } from "../command";
import type { State } from "../engine/state";
import { submit } from "../engine/submit";
import { addressOf, thingAt } from "../engine/things";
import { type Answer, refuse } from "../output/answer";
import { commandLine } from "../session";

export default class Remove extends DataCommand<typeof Remove> {
  static override summary = "Take one thing out of the app; the history keeps it, and undo brings it back";
  static override examples = ["<%= config.bin %> remove taxi-place/library", '<%= config.bin %> remove taxi-place/library --confirm 1b9e0c44 --note "closed"'];
  static override args = { thing: Args.string({ description: "What to take out, as `list` prints it", required: true }) };
  static override flags = writeFlags;

  protected async answer({ args, flags }: Input<typeof Remove>, state: State): Promise<Answer> {
    const { kind, name } = thingAt(state.session, args.thing);
    const before = await state.read(kind, name);
    const address = addressOf({ kind, name });
    if (before === null) throw refuse({ things: [address], why: `it is not stored in ${state.session.target}`, next: [commandLine(state.session, "list", kind.kind)] });
    if (kind.alwaysThere !== undefined) throw refuse({ things: [address], why: `it can never be removed: ${kind.alwaysThere}`, next: [commandLine(state.session, "edit", address)] });
    return submit(state, { verb: "remove", things: [{ kind, name, before, after: null }] }, { words: ["remove", address], ...flags, confirm: flags.confirm, note: flags.note });
  }
}
