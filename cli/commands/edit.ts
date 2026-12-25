import path from "node:path";
import { Args } from "@oclif/core";
import { DataCommand, type Input } from "../command";
import { fileOf } from "../engine/edits";
import { toThingProblem } from "../engine/judge";
import { openThings } from "../engine/open";
import type { State } from "../engine/state";
import { addressOf, inKindOrder } from "../engine/things";
import { worldOf } from "../engine/world";
import { fieldsOf, listFields } from "../kinds/fields";
import type { Answer } from "../output/answer";
import { commandLine } from "../session";

export default class Edit extends DataCommand<typeof Edit> {
  static override summary = "Write things to files of their own, to change them there; stores nothing";
  static override description = "Each edit gets a new folder. Several things named together are checked and stored together. `edit <kind>/<new name>` opens a new thing: a name that is not stored yet, with a file to fill in.";
  static override examples = ["<%= config.bin %> edit stop/jeongja-exit3", "<%= config.bin %> edit home-banners app-version/ios", "<%= config.bin %> edit rest-day/2027-05-04"];
  static override args = { thing: Args.string({ description: "What to change, as `list` prints it; more than one may follow", required: true }) };
  static override strict = false;

  protected async answer({ words }: Input<typeof Edit>, state: State): Promise<Answer> {
    const { session } = state;
    const { edit, opened } = await openThings(state, words);
    const world = worldOf(state, { things: [] });
    const remarks = await Promise.all(opened.map(async (thing) => ((await thing.kind.remarks?.(thing.stored, thing.name, world)) ?? []).map((remark) => toThingProblem({ ...thing, after: null }, remark))));
    const firstOfKind = new Map([...opened].reverse().map((thing) => [thing.kind, thing]));
    return {
      answer: "edit",
      target: session.target,
      edit,
      things: opened.map((thing) => ({ thing: addressOf(thing), file: fileOf(session, edit, addressOf(thing)), isNew: thing.stored === null })),
      remarks: remarks.flat(),
      kinds: inKindOrder([...firstOfKind.values()]).map((thing) => {
        const file = fileOf(session, edit, addressOf(thing));
        const madeBy = thing.kind.madeBy?.replace("<file>", file).replace("<folder>", path.dirname(file));
        return { kind: thing.kind.kind, shows: thing.kind.shows, ...(madeBy !== undefined && { madeBy }), fields: listFields(fieldsOf(thing.kind, thing.name)) };
      }),
      next: [commandLine(session, "apply", edit)],
    };
  }
}
