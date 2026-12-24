import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import type { Json, Target } from "../kinds/kind";
import { canonicalJson } from "../datasets/parts";
import type { ThingChange } from "../output/answer";
import { thingDifferences } from "./diff";
import { homeOf } from "./state";
import { addressOf, type Thing } from "./things";

const CODE_LENGTH = 8;

export interface ProposedThing extends Thing {
  /** The stored value now; null when there is none. */
  before: Json | null;
  after: Json | null;
  /** The two as files, where a file says more than what is stored: what a reader compares. */
  asFiles?: { before: Json; after: Json };
}

/** Everything one command would store, as one change. */
export interface Proposal {
  verb: "apply" | "remove" | "undo";
  things: ProposedThing[];
  undoes?: number;
}

/** Fits only this target, these stored values and these new ones: when any of them moves, so does the code. */
export function confirmCode(target: Target, { things }: Proposal): string {
  const content = things.map((thing) => [addressOf(thing), thing.before, thing.after]);
  return createHash("sha256").update(canonicalJson([target, ...content])).digest("hex").slice(0, CODE_LENGTH);
}

export function toThingChange({ kind, name, before, after, asFiles }: ProposedThing): ThingChange {
  const isGenerated = kind.summarize !== undefined && before !== null && after !== null;
  return {
    thing: addressOf({ kind, name }),
    before,
    after,
    differences: asFiles === undefined ? thingDifferences(before, after) : thingDifferences(asFiles.before, asFiles.after),
    ...(isGenerated && { summary: kind.summarize?.(before, after) }),
  };
}

/**
 * The things that are stored in one write each, home by home. What comes is written in the order the kinds are listed,
 * so nothing names a thing that is not there yet; what goes, goes first and the other way round.
 */
export function byHome(things: readonly ProposedThing[]): ProposedThing[][] {
  const groups = new Map<string, ProposedThing[]>();
  for (const thing of things) groups.set(homeOf(thing.kind), [...(groups.get(homeOf(thing.kind)) ?? []), thing]);
  const isLeaving = (group: ProposedThing[]): boolean => group.every(({ after }) => after === null);
  const all = [...groups.values()];
  return [...all.filter(isLeaving).reverse(), ...all.filter((group) => !isLeaving(group))];
}

export const isSameValue = (a: Json | null, b: Json | null): boolean => isDeepStrictEqual(a, b);
