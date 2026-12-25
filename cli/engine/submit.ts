import { randomUUID } from "node:crypto";
import path from "node:path";
import { withDeployOrder } from "../datasets/deploy-order";
import { fieldsOf, unknownKeys } from "../kinds/fields";
import { UNSEEN_MS } from "../kinds/freshness";
import { invisibleIn } from "../output/visible";
import { type Answer, type Difference, refuse, type ThingChange, type ThingProblem } from "../output/answer";
import { commandLine, gitOutput, rulesOf, type Session } from "../session";
import type { Meta } from "./changes";
import { untoldDifferences } from "./documents";
import { judge, NO_WAY_BACK, putAll } from "./judge";
import { confirmCode, type Proposal, type ProposedThing, type ShownBesideValues, toThingChange } from "./proposal";
import { isDatasetKind, type State } from "./state";
import { addressOf, closedBecause } from "./things";
import { changesToUndoFirst } from "./undo-first";
import { withFiles } from "./world";
import { store } from "./write";

const WHY = "<why>";
const LONGEST_NOTE = 300;

interface Request {
  words: string[];
  confirm: string | undefined;
  note: string | undefined;
}

type Propose = (state: State) => Promise<Proposal>;

function noteProblem(note: string): string | null {
  if (note.trim() === "" || note === WHY) return "a stored change needs --note with the reason in your own words";
  if (note.length > LONGEST_NOTE) return `the note is ${note.length} characters long, and the history has room for ${LONGEST_NOTE}: say why in one line`;
  return invisibleIn(note) ? "the note must be one line of plain text: it holds a line break or a character nobody can see" : null;
}

function metaOf({ checkout }: Session, note = "", again: string): Meta {
  const problem = noteProblem(note);
  if (problem !== null) throw refuse({ why: problem, next: [again] });
  const by = gitOutput(checkout, "config", "user.email");
  if (by === "") throw refuse({ why: "nobody would be named as the author: set `git config user.email` in the checkout", next: [again] });
  const branch = gitOutput(checkout, "rev-parse", "--abbrev-ref", "HEAD");
  return { attempt: randomUUID(), by, task: `${path.basename(checkout)}${branch === "" ? "" : `, branch ${branch}`}`, note: note.trim() };
}

/** The same undo would be refused again, so the way on is another command. */
async function insteadOfUndo(state: State, proposal: Proposal, undoes: number): Promise<{ first: string; next: string }> {
  const { session } = state;
  const [newest, ...older] = await changesToUndoFirst(state, proposal);
  if (newest !== undefined) return { first: `; undo ${[newest, ...older].map((change) => `change ${change}`).join(", then ")} first`, next: commandLine(session, "undo", String(newest)) };
  const isOver = proposal.things.some((thing) => closedBecause(thing, session) !== null);
  return { first: "", next: isOver ? commandLine(session, "history", String(undoes)) : commandLine(session, "edit", ...proposal.things.map(addressOf)) };
}

async function warningsOf(state: State, proposal: Proposal, again: string): Promise<ThingProblem[]> {
  const { problems, warnings } = await judge(state, proposal);
  if (problems.length === 0) return warnings;
  const { release } = rulesOf(state.session);
  const count = problems.length === 1 ? "1 problem" : `${problems.length} problems`;
  const hasUnknownField = proposal.things.some(({ kind, name, after }) => after !== null && unknownKeys(fieldsOf(kind, name), after).length > 0);
  const wait = hasUnknownField ? "; data for a field it does not know waits until the code that knows it is released" : "";
  const { first, next } = proposal.undoes === undefined ? { first: "", next: again } : await insteadOfUndo(state, proposal, proposal.undoes);
  throw refuse({
    things: proposal.things.map(addressOf),
    why: `${release === null ? count : `${count} by the rules of the live release ${release}${wait}`}${first}`,
    problems: release === null ? problems : problems.map((problem) => withDeployOrder(problem, "release")),
    next: [next],
  });
}

async function placeOf(state: State, { things }: Proposal, { kind, name, before, after }: ProposedThing): Promise<string | null> {
  if (before !== null || after === null || !isDatasetKind(kind) || kind.slice.isList !== true) return null;
  const mine = things.filter((thing) => isDatasetKind(thing.kind) && thing.kind.dataset === kind.dataset);
  const names = kind.slice.list(putAll(await state.data(kind.dataset), mine)).map((thing) => thing.name);
  const [previous, following] = [names[names.indexOf(name) - 1], names[names.indexOf(name) + 1]];
  if (previous === undefined) return following === undefined ? "the only one of its list" : `first of its list, before ${following}`;
  return following === undefined ? `last of its list, after ${previous}` : `in its list after ${previous}, before ${following}`;
}

async function toShown(state: State, thing: ProposedThing, { place, untold }: { place: string | null; untold: Difference[] }): Promise<ThingChange> {
  return { ...toThingChange(await withFiles(state, thing), untold), ...(place !== null && { place }) };
}

export async function submit(state: State, propose: Propose, { words, confirm, note }: Request): Promise<Answer & { answer: "preview" | "stored" }> {
  const { session } = state;
  const { target } = session;
  const again = commandLine(session, ...words);
  const proposal = await propose(state);
  const { unchanged = [], unfilled = [], staying = [] } = proposal;
  const preview = { answer: "preview" as const, target, rules: rulesOf(session), unchanged, unfilled, staying };
  if (proposal.things.length === 0) return { ...preview, things: [], warnings: [], confirm: null, next: [] };

  const judged = async (at: State, now: Proposal): Promise<Omit<ShownBesideValues, "untold"> & { untold: Difference[][]; code: string }> => {
    const warnings = await warningsOf(at, now, again);
    const places = await Promise.all(now.things.map((thing) => placeOf(at, now, thing)));
    const untold = await Promise.all(now.things.map((thing) => untoldDifferences(at, thing)));
    return { warnings, places, untold, code: confirmCode(target, now, { warnings, places, untold: untold.flat() }) };
  };
  const { warnings, places, untold, code } = await judged(state, proposal);
  const canUndo = !warnings.some(({ message }) => message.startsWith(NO_WAY_BACK));
  const storing = commandLine(session, ...words, "--confirm", code, "--note", WHY);
  if (confirm === undefined) {
    const things = await Promise.all(proposal.things.map((thing, i) => toShown(state, thing, { place: places[i] ?? null, untold: untold[i] ?? [] })));
    return { ...preview, things, warnings: [...warnings], confirm: code, next: [storing] };
  }

  const refuseOtherThan = (now: string): void => {
    if (now !== confirm) throw refuse({ things: proposal.things.map(addressOf), why: `the code ${confirm} no longer fits: the file, a stored value, a warning or a place in a list changed after that preview`, next: [again] });
  };
  refuseOtherThan(code);
  if (target === "production" && session.release === null) throw refuse({ why: "only the code of the live release may write production, and this is the checkout's own", next: [again] });
  const change = await store(state, proposal, {
    meta: metaOf(session, note, storing),
    propose,
    judge: async (inside, now) => refuseOtherThan((await judged(inside, now)).code),
  });
  const kinds = [...new Set(proposal.things.map(({ kind }) => kind))];
  return {
    answer: "stored",
    target,
    change,
    things: proposal.things.map(addressOf),
    unseenSec: Math.max(...kinds.map(({ kind }) => UNSEEN_MS[kind] ?? 0)) / 1000,
    undo: canUndo ? commandLine(session, "undo", String(change)) : null,
    proofs: target === "production" ? kinds.flatMap(({ proof }) => proof ?? []) : [],
    next: [],
  };
}
