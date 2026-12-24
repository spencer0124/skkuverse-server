import { startOf } from "../kinds/fields";
import { lastChangeNumber } from "./changes";
import { openEdit, type OpenedThing } from "./edits";
import type { State } from "./state";
import { addressOf, closedBecause, inKindOrder, isWhole, kindNamed, refuseClosed, type Thing, thingAt } from "./things";
import { toFile, worldOf } from "./world";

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

/** Writes the named things, or every thing of a named kind, to the files of a new edit. */
export async function openThings(state: State, addresses: readonly string[]): Promise<{ edit: string; opened: OpenedThing[] }> {
  const named = (await Promise.all(addresses.map((address) => thingsAt(state, address)))).flat();
  const things = inKindOrder([...new Map(named.map((thing) => [addressOf(thing), thing])).values()]);
  refuseClosed(state.session, things);
  const lastChange = await lastChangeNumber(state);
  const opened = await Promise.all(things.map((thing) => openThing(state, thing)));
  return { edit: openEdit(state.session, opened, lastChange), opened };
}
