import { Args } from "@oclif/core";
import { DataCommand, type Input, writeFlags } from "../command";
import { proposeRemoval } from "../engine/proposals";
import type { State } from "../engine/state";
import { submit } from "../engine/submit";
import { addressOf, thingAt } from "../engine/things";
import type { Answer } from "../output/answer";

export default class Remove extends DataCommand<typeof Remove> {
  static override summary = "Take one thing out of the app; the history keeps it, and undo brings it back";
  static override examples = ["<%= config.bin %> remove taxi-place/library", '<%= config.bin %> remove taxi-place/library --confirm 1b9e0c44 --note "closed"'];
  static override args = { thing: Args.string({ description: "What to take out, as `list` prints it", required: true }) };
  static override flags = writeFlags;

  protected answer({ args, flags }: Input<typeof Remove>, state: State): Promise<Answer> {
    const thing = thingAt(state.session, args.thing);
    return submit(state, (now) => proposeRemoval(now, thing), { words: ["remove", addressOf(thing)], confirm: flags.confirm, note: flags.note });
  }
}
