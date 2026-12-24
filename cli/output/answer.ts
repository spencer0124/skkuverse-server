import type { Json, Target } from "../kinds/kind";
import type { Field } from "../kinds/fields";

export interface Difference {
  sign: "+" | "-" | "~";
  /** As `photo.original`; `items[3]` or `items[spring-sale]` inside a list; empty for the whole thing. */
  path: string;
  before?: Json;
  after?: Json;
}

export interface ThingChange {
  thing: string;
  /** Null when the thing is added. */
  before: Json | null;
  after: Json | null;
  differences: Difference[];
  /** Stands for the differences of generated data. */
  summary?: string[];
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
  /** The change that put this one back. */
  undoneBy?: number;
  /** `partly` and `unfinished` are writes that stopped on the way; `refused` ones never touched the data. */
  state: "stored" | "partly" | "unfinished" | "refused";
  things: Array<ThingChange & { isStored: boolean }>;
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
      /** What the files alone do not say. */
      remarks: ThingProblem[];
      kinds: Array<{ kind: string; shows: string; madeBy?: string; fields: Field[] }>;
      next: string[];
    }
  | { answer: "preview"; target: Target; rules: Rules; things: ThingChange[]; unchanged: string[]; warnings: ThingProblem[]; confirm: string | null; next: string[] }
  | { answer: "stored"; target: Target; change: number; things: string[]; /** The command that would put it back; not a step to take now. */ undo: string; next: string[] }
  | { answer: "history"; target: Target; changes: LoggedChange[]; next: string[] }
  | { answer: "check"; target: Target; checked: string[]; missing: string[]; over: string[]; warnings: ThingProblem[]; next: string[] };

export interface StopDetails {
  /** `refused`: something must be changed first. `failed`: the same command may work later. */
  answer: "refused" | "failed";
  /** One sentence without its full stop. */
  why: string;
  things?: string[];
  problems?: ThingProblem[];
  /** Changes of other tasks that stand in the way. */
  changes?: LoggedChange[];
  yours?: ThingChange[];
  wrote?: "nothing" | "unknown" | "some";
  next?: string[];
}

/** Ends a command without its answer. Every other error is a bug or a driver's. */
export class Stop extends Error {
  constructor(readonly details: StopDetails) {
    super(details.why);
  }
}

export const refuse = (details: Omit<StopDetails, "answer">): Stop => new Stop({ answer: "refused", ...details });
