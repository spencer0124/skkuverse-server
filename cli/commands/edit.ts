import path from "node:path";
import { Args } from "@oclif/core";
import { DataCommand, type Input } from "../command";
import { lastChangeNumber } from "../engine/changes";
import { fileOf, openEdit, type OpenedThing } from "../engine/edits";
import type { State } from "../engine/state";
import { toThingProblem } from "../engine/judge";
import { addressOf, closedBecause, inKindOrder, isWhole, kindNamed, refuseClosed, type Thing, thingAt } from "../engine/things";
import { toFile, worldOf } from "../engine/world";
import { fieldsOf, listFields, startOf } from "../kinds/fields";
import type { Answer } from "../output/answer";
import { commandLine } from "../session";

async function openThing(state: State, { kind, name }: Thing): Promise<OpenedThing> {
  const stored = await state.read(kind, name);
  const world = worldOf(state, { things: [] });
  if (kind.draft !== undefined) return { kind, name, stored, file: stored, draft: await kind.draft(stored, name, world) };
  const file = stored === null && kind.starter !== undefined ? await kind.starter(name, world) : await toFile(kind, name, stored, world);
  return { kind, name, stored, file: file ?? startOf(kind, name) };
}

async function thingsAt(state: State, address: string): Promise<Thing[]> {
  const kind = kindNamed(address);
  if (kind === null || isWhole(kind)) return [thingAt(state.session, address)];
  const things = (await state.list(kind)).map(({ name }) => ({ kind, name })).filter((thing) => closedBecause(thing, state.session) === null);
  return things.length === 0 ? [thingAt(state.session, address)] : things;
}

export default class Edit extends DataCommand<typeof Edit> {
  static override summary = "Write things to files of their own, to change them there; stores nothing";
  static override description = "Each edit gets a new folder. Several things named together are checked and stored together. A name that does not exist yet starts a new thing.";
  static override examples = ["<%= config.bin %> edit stop/jeongja-exit3", "<%= config.bin %> edit home-banners app-version/ios"];
  static override args = { thing: Args.string({ description: "What to change, as `list` prints it; more than one may follow", required: true }) };
  static override strict = false;

  protected async answer({ words }: Input<typeof Edit>, state: State): Promise<Answer> {
    const { session } = state;
    const named = (await Promise.all(words.map((address) => thingsAt(state, address)))).flat();
    const things = inKindOrder([...new Map(named.map((thing) => [addressOf(thing), thing])).values()]);
    refuseClosed(session, things);
    const lastChange = await lastChangeNumber(state);
    const opened = await Promise.all(things.map((thing) => openThing(state, thing)));
    const edit = openEdit(session, opened, lastChange);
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
