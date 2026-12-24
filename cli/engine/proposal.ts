import { createHash } from "node:crypto";
import type { Json, Target } from "../kinds/kind";
import { canonicalJson } from "../datasets/parts";
import type { ThingChange, ThingProblem } from "../output/answer";
import type { LoggedThing } from "./changes";
import { thingDifferences } from "./diff";
import { homeOf } from "./state";
import { addressOf, type Thing } from "./things";

const CODE_LENGTH = 8;

export interface ProposedThing extends Thing, Pick<LoggedThing, "listOrder" | "hiddenFields"> {
  before: Json | null;
  after: Json | null;
  asFiles?: { before: Json; after: Json };
}

export interface Proposal {
  verb: "apply" | "remove" | "undo";
  things: ProposedThing[];
  undoes?: number;
  unchanged?: string[];
  unfilled?: Array<{ thing: string; fields: string[] }>;
  staying?: Array<{ thing: string; changes: number[] }>;
}

export interface ShownBesideValues {
  warnings: readonly ThingProblem[];
  places: ReadonlyArray<string | null>;
}

export function confirmCode(target: Target, { things }: Proposal, { warnings, places }: ShownBesideValues = { warnings: [], places: [] }): string {
  const content = things.map((thing) => [addressOf(thing), thing.before, thing.after]);
  const inAnyOrder = warnings.map((warning) => canonicalJson(warning)).sort();
  return createHash("sha256").update(canonicalJson([target, content, inAnyOrder, places])).digest("hex").slice(0, CODE_LENGTH);
}

export function toThingChange({ kind, name, before, after, asFiles }: ProposedThing): ThingChange {
  const summary = before !== null && after !== null ? kind.summarize?.(before, after) : undefined;
  return {
    thing: addressOf({ kind, name }),
    before,
    after,
    differences: asFiles === undefined ? thingDifferences(before, after) : thingDifferences(asFiles.before, asFiles.after),
    ...(summary !== undefined && { summary }),
  };
}

export function byHome(things: readonly ProposedThing[]): ProposedThing[][] {
  const groups = new Map<string, ProposedThing[]>();
  for (const thing of things) groups.set(homeOf(thing.kind), [...(groups.get(homeOf(thing.kind)) ?? []), thing]);
  return [...groups.values()];
}
