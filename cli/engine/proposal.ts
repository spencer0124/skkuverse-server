import { createHash } from "node:crypto";
import type { Json, Target } from "../kinds/kind";
import { canonicalJson } from "../datasets/parts";
import type { ThingChange } from "../output/answer";
import type { LoggedThing } from "./changes";
import { thingDifferences } from "./diff";
import { homeOf } from "./state";
import { addressOf, type Thing } from "./things";

const CODE_LENGTH = 8;

export interface ProposedThing extends Thing, Pick<LoggedThing, "among" | "unshown"> {
  before: Json | null;
  after: Json | null;
  asFiles?: { before: Json; after: Json };
}

export interface Proposal {
  verb: "apply" | "remove" | "undo";
  things: ProposedThing[];
  undoes?: number;
  /** Named by the command and already as it asks. */
  unchanged?: string[];
  /** New things whose files still wait to be filled in. */
  unfilled?: Array<{ thing: string; fields: string[] }>;
  /** Things of the same name that changed after the change to undo, and stay as they are. */
  staying?: Array<{ thing: string; changes: number[] }>;
}

export function confirmCode(target: Target, { things }: Proposal): string {
  const content = things.map((thing) => [addressOf(thing), thing.before, thing.after]);
  return createHash("sha256").update(canonicalJson([target, ...content])).digest("hex").slice(0, CODE_LENGTH);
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

/** The things of one dataset or collection together, in the order the kinds have. */
export function byHome(things: readonly ProposedThing[]): ProposedThing[][] {
  const groups = new Map<string, ProposedThing[]>();
  for (const thing of things) groups.set(homeOf(thing.kind), [...(groups.get(homeOf(thing.kind)) ?? []), thing]);
  return [...groups.values()];
}
