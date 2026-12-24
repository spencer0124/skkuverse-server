import { Args } from "@oclif/core";
import { DataCommand, type Input, writeFlags } from "../command";
import { type ChangeDocument, laterChanges, readChange, toLoggedChange } from "../engine/changes";
import { isSameValue, type ProposedThing } from "../engine/proposal";
import type { State } from "../engine/state";
import { submit } from "../engine/submit";
import { inKindOrder, thingAt } from "../engine/things";
import { type Answer, refuse } from "../output/answer";
import { commandLine } from "../session";

/** A thing a stopped write never reached, or one already put back, needs nothing. */
async function toUndo(state: State, { things }: ChangeDocument): Promise<{ undoing: ProposedThing[]; settled: string[]; blocked: string[] }> {
  const found = { undoing: [] as ProposedThing[], settled: [] as string[], blocked: [] as string[] };
  for (const { thing, before, after } of things) {
    const { kind, name } = thingAt(state.session, thing);
    const now = await state.read(kind, name);
    if (isSameValue(now, before)) found.settled.push(thing);
    else if (isSameValue(now, after)) found.undoing.push({ kind, name, before: now, after: before });
    else found.blocked.push(thing);
  }
  return found;
}

export default class Undo extends DataCommand<typeof Undo> {
  static override summary = "Put back everything one change replaced, as a new change";
  static override description = "Refused when a later change touched the same thing: undo that one first, or edit the thing.";
  static override examples = ["<%= config.bin %> undo 57", '<%= config.bin %> undo 57 --confirm 90d1c7aa --note "wrong picture"'];
  static override args = { change: Args.integer({ description: "The number `history` and a stored change print", required: true, min: 1 }) };
  static override flags = writeFlags;

  protected async answer({ args, flags }: Input<typeof Undo>, state: State): Promise<Answer> {
    const { session } = state;
    const change = await readChange(state, args.change);
    if (change === null) throw refuse({ why: `there is no change ${args.change} in ${session.target}`, next: [commandLine(session, "history")] });
    if (change.state === "refused") throw refuse({ why: `change ${args.change} was refused and never stored, so there is nothing to undo`, next: [commandLine(session, "history")] });
    const { undoing, settled, blocked } = await toUndo(state, change);
    if (blocked.length > 0) await this.refuseBlocked(state, args.change, blocked);
    const words = ["undo", String(args.change)];
    return submit(state, { verb: "undo", things: inKindOrder(undoing), undoes: args.change }, { words, confirm: flags.confirm, note: flags.note, unchanged: settled });
  }

  private async refuseBlocked(state: State, change: number, blocked: string[]): Promise<never> {
    const later = await laterChanges(state, blocked, change);
    const [newest] = later;
    throw refuse({
      things: blocked,
      why: newest === undefined ? `something other than this CLI changed it after change ${change}` : `change ${newest._id} came after change ${change} and touched it too`,
      changes: await Promise.all(later.map((each) => toLoggedChange(state, each))),
      next: [newest === undefined ? commandLine(state.session, "edit", ...blocked) : commandLine(state.session, "undo", String(newest._id))],
    });
  }
}

