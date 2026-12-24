import { Args } from "@oclif/core";
import { DataCommand, type Input, writeFlags } from "../command";
import { laterChanges, toLoggedChange } from "../engine/changes";
import { type Edit, markStored, readEdit } from "../engine/edits";
import { shapeProblems } from "../engine/judge";
import { isSameValue, type ProposedThing, toThingChange } from "../engine/proposal";
import type { State } from "../engine/state";
import { submit } from "../engine/submit";
import { addressOf, inKindOrder, refuseClosed, type Thing, thingAt } from "../engine/things";
import { toFile, worldOf } from "../engine/world";
import type { Json } from "../kinds/kind";
import { type Answer, refuse } from "../output/answer";
import { commandLine } from "../session";

interface FiledThing extends ProposedThing {
  file: Json;
  /** What the file said when `edit` wrote it, and what `edit` would write now. */
  opened: Json;
  reopened: Json | null;
}

const filedIn = (edit: Edit, thing: Thing): Json => edit.files.get(addressOf(thing)) as Json;

/** A kind that stores less than its file says works on the file, so its file's shape is judged before the kind sees it, and with it the others'. */
function refuseShapes(edit: Edit, things: readonly Thing[], again: string): void {
  const found = things.map((thing) => ({ thing, problems: shapeProblems({ ...thing, before: null, after: filedIn(edit, thing) }) }));
  if (!found.some(({ thing, problems }) => thing.kind.toStored !== undefined && problems.length > 0)) return;
  const problems = found.flatMap((each) => each.problems);
  throw refuse({ things: things.map(addressOf), why: problems.length === 1 ? "1 problem" : `${problems.length} problems`, problems, next: [again] });
}

async function toFiledThing(state: State, edit: Edit, { kind, name }: Thing): Promise<FiledThing> {
  const file = filedIn(edit, { kind, name });
  const { file: opened, stored } = edit.base.things[addressOf({ kind, name })] as Edit["base"]["things"][string];
  const world = worldOf(state, { things: [] });
  const before = await state.read(kind, name);
  const after = kind.toStored === undefined ? file : await kind.toStored(file, name, world);
  const isStillNew = before === null && stored === null;
  const isFilled = kind.toFile !== undefined && !(isStillNew && kind.starter !== undefined);
  const reopened = isStillNew && !isFilled ? opened : await toFile(kind, name, before, world);
  return { kind, name, before, after, file, opened, reopened, ...(isFilled && { asFiles: { before: opened, after: file } }) };
}

async function refuseConflicts(state: State, { base }: Edit, things: FiledThing[]): Promise<void> {
  const moved = things.filter(({ opened, reopened }) => !isSameValue(opened, reopened));
  if (moved.length === 0) return;
  const addresses = moved.map(addressOf);
  const later = await laterChanges(state, addresses, base.lastChange);
  const by = later.length === 0 ? "something other than this CLI replaced it" : `${later.map(({ _id }) => `change ${_id}`).join(" and ")} replaced it`;
  throw refuse({
    things: addresses,
    why: `${by} after you ran edit`,
    changes: await Promise.all(later.map((change) => toLoggedChange(state, change))),
    yours: moved.map(({ kind, name, opened, file }) => toThingChange({ kind, name, before: opened, after: file })),
    next: [commandLine(state.session, "edit", ...Object.keys(base.things))],
  });
}

export default class Apply extends DataCommand<typeof Apply> {
  static override summary = "Show what the files of an edit would change; store it when the code of that preview comes back";
  static override description = "Without --confirm it only checks and shows. It checks everything the app would refuse or never show, and says all of it at once.";
  static override examples = ["<%= config.bin %> apply jeongja-exit3-1", '<%= config.bin %> apply jeongja-exit3-1 --confirm 7f3a91c2 --note "exit 3 moved"'];
  static override args = { edit: Args.string({ description: "The name `edit` printed", required: true }) };
  static override flags = writeFlags;

  protected async answer({ args, flags }: Input<typeof Apply>, state: State): Promise<Answer> {
    const edit = readEdit(state.session, args.edit);
    const words = ["apply", edit.name];
    const addresses = Object.keys(edit.base.things);
    const touched = addresses.filter((address) => !isSameValue(edit.files.get(address) ?? null, edit.base.things[address]?.file ?? null)).map((address) => thingAt(state.session, address));
    refuseClosed(state.session, touched);
    refuseShapes(edit, touched, commandLine(state.session, ...words));
    const filed = await Promise.all(touched.map((thing) => toFiledThing(state, edit, thing)));
    const things = inKindOrder(filed.filter(({ before, after }) => !isSameValue(before, after)));
    await refuseConflicts(state, edit, things as FiledThing[]);
    const changing = new Set(things.map(addressOf));
    const answer = await submit(
      state,
      { verb: "apply", things },
      { words, confirm: flags.confirm, note: flags.note, unchanged: addresses.filter((address) => !changing.has(address)) },
    );
    if (answer.answer === "stored") markStored(state.session, edit, answer.change);
    return answer;
  }
}
