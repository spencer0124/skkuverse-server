import { Args } from "@oclif/core";
import { DataCommand, type Input, writeFlags } from "../command";
import { proposeUndo } from "../engine/proposals";
import type { State } from "../engine/state";
import { submit } from "../engine/submit";
import type { Answer } from "../output/answer";

export default class Undo extends DataCommand<typeof Undo> {
  static override summary = "Put back everything one change replaced, as a new change";
  static override description = "Refused when the thing is no longer as that change left it: undo the later change first, or edit the thing. What it puts back is checked like an edit.";
  static override examples = ["<%= config.bin %> undo 57", '<%= config.bin %> undo 57 --confirm 90d1c7aa --note "wrong picture"'];
  static override args = { change: Args.integer({ description: "The number `history` and a stored change print", required: true, min: 1 }) };
  static override flags = writeFlags;

  protected answer({ args, flags }: Input<typeof Undo>, state: State): Promise<Answer> {
    return submit(state, (now) => proposeUndo(now, args.change), { words: ["undo", String(args.change)], confirm: flags.confirm, note: flags.note });
  }
}
