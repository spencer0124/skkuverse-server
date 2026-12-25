import type { Json } from "../kinds/kind";
import { type ChangeDocument, changesAfter } from "./changes";
import { isSame } from "./diff";
import { problemsOf } from "./judge";
import type { Proposal, ProposedThing } from "./proposal";
import type { State } from "./state";
import { addressOf, inKindOrder, thingIfKnown } from "./things";

const LOOKED_AT = 20;

const addressesIn = ({ things }: ChangeDocument): string[] => things.map(({ thing }) => thing);

const doShareThing = (one: ChangeDocument, other: ChangeDocument): boolean => addressesIn(one).some((address) => addressesIn(other).includes(address));

/** Without the changes that were undone since, and what undid them. */
function stillInPlace(newestFirst: readonly ChangeDocument[]): ChangeDocument[] {
  const gone = new Set<number>();
  for (const { _id, undoes } of newestFirst) {
    if (gone.has(_id) || undoes === undefined || !newestFirst.some((change) => change._id === undoes)) continue;
    gone.add(_id).add(undoes);
  }
  return newestFirst.filter(({ _id }) => !gone.has(_id));
}

/** Everything these changes replaced, as it would come back if they were undone from the newest on. */
async function undone(state: State, newestFirst: readonly ChangeDocument[]): Promise<ProposedThing[] | null> {
  const things = new Map<string, ProposedThing>();
  for (const { things: logged } of newestFirst) {
    for (const { thing: address, before, after } of logged) {
      const known = thingIfKnown(address);
      if (known === null) return null;
      const value: Json | null = things.has(address) ? (things.get(address) as ProposedThing).after : await state.read(known.kind, known.name);
      if (!isSame(value, after)) return null;
      things.set(address, { ...known, before: things.get(address)?.before ?? value, after: before });
    }
  }
  return [...things.values()];
}

/** The numbers of the later changes, newest first, without whose undo this one stays refused; none when nothing later is the reason. */
export async function changesToUndoFirst(state: State, { things, undoes }: Proposal): Promise<number[]> {
  if (undoes === undefined) return [];
  const own = new Set(things.map(addressOf));
  const passes = async (changes: readonly ChangeDocument[]): Promise<boolean> => {
    const others = await undone(state, changes);
    if (others === null) return false;
    return (await problemsOf(state, { verb: "undo", things: inKindOrder([...others.filter((thing) => !own.has(addressOf(thing))), ...things]) })).length === 0;
  };
  let needed = stillInPlace(await changesAfter(state, undoes, LOOKED_AT));
  if (needed.length === 0 || !(await passes(needed))) return [];
  for (const change of [...needed].reverse()) {
    const rest = needed.filter((other) => other !== change);
    const holdsOlder = rest.some((other) => other._id < change._id && doShareThing(other, change));
    if (!holdsOlder && (await passes(rest))) needed = rest;
  }
  return needed.map(({ _id }) => _id);
}
