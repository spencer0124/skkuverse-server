import { Args } from "@oclif/core";
import { DataCommand, type Input } from "../command";
import { type ChangeDocument, listChanges, readChange, toLoggedChange } from "../engine/changes";
import type { State } from "../engine/state";
import { addressOf, thingAt } from "../engine/things";
import { type Answer, refuse } from "../output/answer";
import { commandLine } from "../session";

const NEWEST = 20;

async function changesFor(state: State, what: string | undefined): Promise<ChangeDocument[]> {
  if (what === undefined) return listChanges(state, { limit: NEWEST });
  if (!/^\d+$/.test(what)) return listChanges(state, { thing: addressOf(thingAt(state.session, what)), limit: NEWEST });
  const change = await readChange(state, Number(what));
  if (change === null) throw refuse({ why: `there is no change ${what} in ${state.session.target}`, next: [commandLine(state.session, "history")] });
  return [change];
}

export default class History extends DataCommand<typeof History> {
  static override summary = "Show who changed what, when and why, newest first";
  static override description = `Shows the newest ${NEWEST} changes of everything or of one thing, or one change by its number.`;
  static override examples = ["<%= config.bin %> history", "<%= config.bin %> history stop/jeongja-exit3", "<%= config.bin %> history 57"];
  static override args = { what: Args.string({ description: "A thing, or a change's number" }) };

  protected async answer({ args }: Input<typeof History>, state: State): Promise<Answer> {
    const changes = await Promise.all((await changesFor(state, args.what)).map((change) => toLoggedChange(state, change)));
    const newest = changes.find((change) => change.state !== "refused");
    return { answer: "history", target: state.session.target, changes, next: newest === undefined ? [] : [commandLine(state.session, "undo", String(newest.change))] };
  }
}
