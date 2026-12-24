import path from "node:path";

import { fieldsOf, unknownKeys } from "../kinds/fields";
import { type Answer, refuse } from "../output/answer";
import { commandLine, gitOutput, rulesOf, type Session } from "../session";
import type { Meta } from "./changes";
import { judge } from "./judge";
import { confirmCode, type Proposal, toThingChange } from "./proposal";
import type { State } from "./state";
import { addressOf } from "./things";
import { withFiles } from "./world";
import { store } from "./write";

export const WHY = "<why>";

interface Request {
  /** The command and what it was given, as `apply jeongja-exit3-1`. */
  words: string[];
  confirm: string | undefined;
  note: string | undefined;
  /** Things the command names that stay as they are. */
  unchanged?: string[];
}

function metaOf({ checkout }: Session, note: string | undefined, again: string): Meta {
  if (note === undefined || note.trim() === "" || note === WHY) {
    throw refuse({ why: `a stored change needs --note with the reason in your own words`, next: [again] });
  }
  const by = gitOutput(checkout, "config", "user.email");
  if (by === "") throw refuse({ why: "nobody would be named as the author: set `git config user.email` in the checkout", next: [again] });
  const branch = gitOutput(checkout, "rev-parse", "--abbrev-ref", "HEAD");
  return { by, task: `${path.basename(checkout)}${branch === "" ? "" : `, branch ${branch}`}`, note: note.trim() };
}

/** The one way to the data: judged, then shown with a code, then stored when that very code comes back. */
export async function submit(state: State, proposal: Proposal, { words, confirm, note, unchanged = [] }: Request): Promise<Answer & { answer: "preview" | "stored" }> {
  const { session } = state;
  const { target } = session;
  const again = commandLine(session, ...words);
  if (proposal.things.length === 0) return { answer: "preview", target, rules: rulesOf(session), things: [], unchanged, warnings: [], confirm: null, next: [] };
  const { problems, warnings } = await judge(state, proposal);
  if (problems.length > 0) {
    const { release } = rulesOf(session);
    const count = problems.length === 1 ? "1 problem" : `${problems.length} problems`;
    const hasUnknownField = proposal.things.some(({ kind, name, after }) => after !== null && unknownKeys(fieldsOf(kind, name), after).length > 0);
    const wait = hasUnknownField ? "; data for a field it does not know waits until the code that knows it is released" : "";
    throw refuse({
      things: proposal.things.map(addressOf),
      why: release === null ? count : `${count} by the rules of the live release ${release}${wait}`,
      problems,
      next: [again],
    });
  }
  const code = confirmCode(target, proposal);
  if (confirm === undefined) {
    return {
      answer: "preview",
      target,
      rules: rulesOf(session),
      things: (await Promise.all(proposal.things.map((thing) => withFiles(state, thing)))).map(toThingChange),
      unchanged,
      warnings,
      confirm: code,
      next: [commandLine(session, ...words, "--confirm", code, "--note", WHY)],
    };
  }
  if (confirm !== code) throw refuse({ things: proposal.things.map(addressOf), why: `the code ${confirm} no longer fits: the file or the stored value changed after that preview`, next: [again] });
  const change = await store(state, proposal, metaOf(session, note, commandLine(session, ...words, "--confirm", code, "--note", WHY)));
  return { answer: "stored", target, change, things: proposal.things.map(addressOf), undo: commandLine(session, "undo", String(change)), next: [] };
}

