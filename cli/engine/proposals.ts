import { KINDS } from "../kinds";
import type { Json } from "../kinds/kind";
import { textsIn } from "../kinds/pictures";
import { type LoggedChange, refuse, Stop, type ThingProblem } from "../output/answer";
import { commandLine } from "../session";
import { changedSince, type ChangeDocument, laterChangesNaming, readChange, toLoggedChange } from "./changes";
import { isSame, pathText } from "./diff";
import type { Edit } from "./edits";
import { shapeProblems } from "./judge";
import { type Proposal, type ProposedThing, toThingChange } from "./proposal";
import { asJson, type State } from "./state";
import { addressOf, inKindOrder, refuseClosed, type Thing, thingAt } from "./things";
import { toFile, worldOf } from "./world";

interface EditedThing extends Thing {
  /** The file as it is now, as `edit` wrote it, and the value `edit` read. */
  file: Json;
  opened: Json | null;
  storedThen: Json | null;
}

const OTHERS = "something other than this CLI";

async function whoChanged(state: State, things: readonly Thing[], after: number): Promise<{ who: string; changes: LoggedChange[]; newest: ChangeDocument | undefined; isByOthersToo: boolean }> {
  const found = await Promise.all(things.map((thing) => changedSince(state, thing, after)));
  const byNumber = new Map(found.flatMap(({ changes }) => changes.map((change) => [change._id, change])));
  const newestFirst = [...byNumber.values()].sort((a, b) => b._id - a._id);
  const isByOthersToo = found.some((each) => each.isByOthersToo);
  return {
    who: [...newestFirst.map(({ _id }) => `change ${_id}`), ...(isByOthersToo ? [OTHERS] : [])].join(" and "),
    changes: await Promise.all(newestFirst.map((change) => toLoggedChange(state, change))),
    newest: newestFirst[0],
    isByOthersToo,
  };
}

/** `edit` wrote a proposal, not a reading, for a thing that is not stored: nothing it could conflict with. */
const isOwnStart = ({ kind }: Thing): boolean => kind.toFile === undefined || kind.starter !== undefined;

const shapeOf = ({ kind, name, file }: EditedThing): ThingProblem[] => shapeProblems({ kind, name, before: null, after: file });

/** The fields a starting file leaves open: those its shape refuses, and the texts it leaves empty. */
function openFields(thing: EditedThing): string[] {
  const empty = textsIn(thing.file).filter(({ text }) => text === "").map(({ path }) => pathText(path));
  return [...new Set([...empty, ...shapeOf(thing).map(({ path }) => path)])];
}

export async function proposeEdit(state: State, edit: Edit): Promise<Proposal> {
  const { session } = state;
  const all = Object.entries(edit.base.things).map(([address, { file: opened, stored }]): EditedThing => ({ ...thingAt(session, address), file: edit.files.get(address) as Json, opened, storedThen: stored }));
  const edited = all.filter(({ file, opened }) => !isSame(file, opened));
  const started = all.filter((thing) => !edited.includes(thing) && thing.storedThen === null && isOwnStart(thing));
  const ready = started.filter((thing) => thing.kind.starter !== undefined && openFields(thing).length === 0);
  const unfilled = started.filter((thing) => !ready.includes(thing));
  const wanted = [...edited, ...ready];

  const again = commandLine(session, "apply", edit.name);
  refuseClosed(session, wanted);
  refuseShapes(edited, again);
  const world = worldOf(state, { things: [] });
  const toStored = async ({ kind, name, file }: EditedThing): Promise<Json | null> => {
    try {
      return kind.toStored === undefined ? file : await kind.toStored(file, name, world);
    } catch (error) {
      throw error instanceof Stop ? new Stop({ next: [again], ...error.details }) : error;
    }
  };
  const things = await Promise.all(
    wanted.map(async (thing) => {
      const before = await state.read(thing.kind, thing.name);
      const after = await toStored(thing);
      return { ...thing, before, after: after === null ? null : asJson(after) };
    }),
  );
  const changing = things.filter(({ before, after }) => !isSame(before, after));
  await refuseConflicts(state, edit, changing);
  const settled = new Set([...changing, ...unfilled].map(addressOf));
  return {
    verb: "apply",
    things: inKindOrder(changing.map(({ kind, name, before, after }): ProposedThing => ({ kind, name, before, after }))),
    unchanged: all.map(addressOf).filter((address) => !settled.has(address)),
    unfilled: unfilled.map((thing) => ({ thing: addressOf(thing), fields: openFields(thing) })),
  };
}

/** `toStored` may trust the shape of a file, so what a shape refuses is said before it is asked. */
function refuseShapes(things: readonly EditedThing[], again: string): void {
  const found = things.map((thing) => ({ thing, problems: shapeOf(thing) }));
  if (!found.some(({ thing, problems }) => thing.kind.toStored !== undefined && problems.length > 0)) return;
  const problems = found.flatMap((each) => each.problems);
  throw refuse({ things: things.map(addressOf), why: problems.length === 1 ? "1 problem" : `${problems.length} problems`, problems, next: [again] });
}

async function refuseConflicts(state: State, { base }: Edit, things: ReadonlyArray<EditedThing & ProposedThing>): Promise<void> {
  const world = worldOf(state, { things: [] });
  const fileNow = ({ kind, name, before, opened, storedThen }: EditedThing & ProposedThing): Promise<Json | null> | Json | null =>
    before === null && storedThen === null && isOwnStart({ kind, name }) ? opened : toFile(kind, name, before, world);
  const now = await Promise.all(things.map(fileNow));
  const moved = things.filter(({ opened }, i) => !isSame(opened, now[i] ?? null));
  if (moved.length === 0) return;
  const replaced = moved.filter(({ before, storedThen }) => !isSame(before, storedThen));
  const { who, changes } = await whoChanged(state, replaced, base.lastChange);
  throw refuse({
    things: moved.map(addressOf),
    why: replaced.length > 0 ? `${who} replaced it after you ran edit` : "other data that `edit` filled this file from changed after you ran it",
    changes,
    yours: moved.map(({ kind, name, opened, file }) => toThingChange({ kind, name, before: opened, after: file })),
    next: [commandLine(state.session, "edit", ...Object.keys(base.things))],
  });
}

export async function proposeRemoval(state: State, { kind, name }: Thing): Promise<Proposal> {
  const { session } = state;
  const before = await state.read(kind, name);
  const address = addressOf({ kind, name });
  if (before === null) throw refuse({ things: [address], why: `it is not stored in ${session.target}`, next: [commandLine(session, "list", kind.kind)] });
  if (kind.alwaysThere !== undefined) throw refuse({ things: [address], why: `it can never be removed: ${kind.alwaysThere}`, next: [commandLine(session, "edit", address)] });
  return { verb: "remove", things: [{ kind, name, before, after: null }] };
}

export async function proposeUndo(state: State, number: number): Promise<Proposal> {
  const { session } = state;
  const change = await readChange(state, number);
  if (change === null) throw refuse({ why: `there is no change ${number} in ${session.target}`, next: [commandLine(session, "history")] });
  const things = await Promise.all(
    change.things.map(async ({ thing, before, after, among, unshown }) => {
      const { kind, name } = thingAt(session, thing);
      return { undone: { kind, name, before: await state.read(kind, name), after: before, ...(among && { among }), ...(unshown && { unshown }) }, stored: after };
    }),
  );
  const isBack = ({ undone }: (typeof things)[number]): boolean => isSame(undone.before, undone.after);
  const blocked = things.filter((each) => !isBack(each) && !isSame(each.undone.before, each.stored)).map(({ undone }) => undone);
  if (blocked.length > 0) await refuseBlocked(state, number, blocked);
  const undoing = things.filter((each) => !isBack(each)).map(({ undone }) => undone);
  return { verb: "undo", things: inKindOrder(undoing), undoes: number, unchanged: things.filter(isBack).map(({ undone }) => addressOf(undone)), staying: await stayingWith(state, number, undoing) };
}

async function refuseBlocked(state: State, number: number, blocked: readonly Thing[]): Promise<never> {
  const { who, changes, newest, isByOthersToo } = await whoChanged(state, blocked, number);
  throw refuse({
    things: blocked.map(addressOf),
    why: `${who} replaced it after change ${number}`,
    changes,
    next: [newest === undefined || isByOthersToo ? commandLine(state.session, "edit", ...blocked.map(addressOf)) : commandLine(state.session, "undo", String(newest._id))],
  });
}

async function stayingWith(state: State, number: number, undoing: readonly Thing[]): Promise<Proposal["staying"]> {
  const own = new Set(undoing.map(addressOf));
  const names = new Set(undoing.map(({ name }) => name).filter((name) => name !== ""));
  const related = [...names].flatMap((name) => KINDS.map((kind) => ({ kind, name }))).filter((thing) => !own.has(addressOf(thing)));
  const later = await laterChangesNaming(state, related.map(addressOf), number);
  const found = await Promise.all(
    related.map(async ({ kind, name }) => {
      const thing = addressOf({ kind, name });
      const changes = later.filter((change) => change.things.some((each) => each.thing === thing));
      const before = changes.at(-1)?.things.find((each) => each.thing === thing)?.before ?? null;
      return changes.length === 0 || isSame(await state.read(kind, name), before) ? [] : [{ thing, changes: changes.map(({ _id }) => _id).reverse() }];
    }),
  );
  return found.flat();
}
