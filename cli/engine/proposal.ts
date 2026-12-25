import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import type { Json, Target } from "../kinds/kind";
import { canonicalJson } from "../datasets/parts";
import type { Difference, ThingChange, ThingProblem } from "../output/answer";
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
  /** What changes in the stored documents beside the values. */
  untold?: readonly Difference[];
}

export function confirmCode(target: Target, { things }: Proposal, { warnings, places, untold = [] }: ShownBesideValues = { warnings: [], places: [] }): string {
  const content = things.map((thing) => [addressOf(thing), thing.before, thing.after]);
  const inAnyOrder = warnings.map((warning) => canonicalJson(warning)).sort();
  return createHash("sha256").update(canonicalJson([target, content, inAnyOrder, places, untold])).digest("hex").slice(0, CODE_LENGTH);
}

export function toThingChange({ kind, name, before, after, asFiles }: ProposedThing, untold: readonly Difference[] = []): ThingChange {
  const summary = before !== null && after !== null ? kind.summarize?.(before, after) : undefined;
  const told = thingDifferences(before, after);
  const inFile = asFiles === undefined ? told : thingDifferences(asFiles.before, asFiles.after);
  return {
    thing: addressOf({ kind, name }),
    before,
    after,
    differences: [...told, ...untold],
    ...(summary !== undefined && { summary }),
    ...(!isDeepStrictEqual(inFile, told) && { inFile }),
  };
}

export function byHome(things: readonly ProposedThing[]): ProposedThing[][] {
  const groups = new Map<string, ProposedThing[]>();
  for (const thing of things) groups.set(homeOf(thing.kind), [...(groups.get(homeOf(thing.kind)) ?? []), thing]);
  return [...groups.values()];
}
