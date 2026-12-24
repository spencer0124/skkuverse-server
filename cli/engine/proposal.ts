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
  before: Json | null;
  after: Json | null;
  asFiles?: { before: Json; after: Json };
}

export interface Proposal {
  verb: "apply" | "remove" | "undo";
  things: ProposedThing[];
  undoes?: number;
}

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

export function byHome(things: readonly ProposedThing[]): ProposedThing[][] {
  const groups = new Map<string, ProposedThing[]>();
  for (const thing of things) groups.set(homeOf(thing.kind), [...(groups.get(homeOf(thing.kind)) ?? []), thing]);
  const isLeaving = (group: ProposedThing[]): boolean => group.every(({ after }) => after === null);
  const all = [...groups.values()];
  return [...all.filter(isLeaving).reverse(), ...all.filter((group) => !isLeaving(group))];
}

export const isSameValue = (a: Json | null, b: Json | null): boolean => isDeepStrictEqual(a, b);
