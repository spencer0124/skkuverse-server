import type { Json, Target } from "../kinds/kind";
import type { Field } from "../kinds/fields";

export interface Difference {
  sign: "+" | "-" | "~";
  /** As `photo.original`; inside a list `items[3]`, or `items[spring-sale]` where the items have names; empty for the whole thing. */
  path: string;
  before?: Json;
  after?: Json;
  /** Where in its list a new item stands. */
  place?: string;
}

export interface ThingChange {
  thing: string;
  before: Json | null;
  after: Json | null;
  /** Everything that changes in what is stored. */
  differences: Difference[];
  /** The same change in the file `edit` writes, where that shows it otherwise; it never stands for the differences. */
  inFile?: Difference[];
  /** Sums the differences up; it never stands for them. */
  summary?: string[];
  /** Where in its list a new thing would stand. */
  place?: string;
}

export interface ThingProblem {
  /** Empty when the problem is in no single thing. */
  thing: string;
  path: string;
  message: string;
  now?: Json;
}

export interface LoggedChange {
  change: number;
  at: string;
  by: string;
  task: string;
  note: string;
  undoes?: number;
  undoneBy?: number;
  things: ThingChange[];
}

/** Whose schemas and rules judged the change: a release's tag, or null for this checkout's own code. */
export interface Rules {
  release: string | null;
  /** When it went live, from the tag's name; null when the name does not say. */
  releasedAt: string | null;
}

export type Answer =
  | { answer: "kinds"; target: Target; kinds: Array<{ kind: string; shows: string; things: number }>; next: string[] }
  | { answer: "things"; target: Target; things: Array<{ thing: string; label: string }>; next: string[] }
  | {
      answer: "edit";
      target: Target;
      edit: string;
      things: Array<{ thing: string; file: string; isNew: boolean }>;
      remarks: ThingProblem[];
      kinds: Array<{ kind: string; shows: string; madeBy?: string; fields: Field[] }>;
      next: string[];
    }
  | {
      answer: "preview";
      target: Target;
      rules: Rules;
      things: ThingChange[];
      unchanged: string[];
      /** New things whose file still waits for these fields. */
      unfilled: Array<{ thing: string; fields: string[] }>;
      /** For an undo: things of the same name that changed since, by these changes, and stay as they are. */
      staying: Array<{ thing: string; changes: number[] }>;
      warnings: ThingProblem[];
      confirm: string | null;
      next: string[];
    }
  | {
      answer: "stored";
      target: Target;
      change: number;
      things: string[];
      /** The longest the app can go on showing what was there before. */
      unseenSec: number;
      /** Null when the preview warned that no undo could put everything back. */
      undo: string | null;
      /** Commands that prove the change, to run after `unseenSec`. */
      proofs: string[];
      /** What failed after the change was stored. */
      warnings?: ThingProblem[];
      next: string[];
    }
  | { answer: "history"; target: Target; changes: LoggedChange[]; next: string[] }
  | { answer: "check"; target: Target; checked: string[]; missing: string[]; over: string[]; warnings: ThingProblem[]; next: string[] };

export interface StopDetails {
  /** `refused`: something must be changed first. `failed`: the same command may work later. */
  answer: "refused" | "failed";
  why: string;
  things?: string[];
  problems?: ThingProblem[];
  changes?: LoggedChange[];
  yours?: ThingChange[];
  wrote?: "nothing" | "unknown";
  next?: string[];
}

export class Stop extends Error {
  constructor(readonly details: StopDetails) {
    super(details.why);
  }
}

export const refuse = (details: Omit<StopDetails, "answer">): Stop => new Stop({ answer: "refused", ...details });
