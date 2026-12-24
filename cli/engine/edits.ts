import fs from "node:fs";
import path from "node:path";
import type { Json, Target } from "../kinds/kind";
import { refuse } from "../output/answer";
import { commandLine, type Session } from "../session";
import { addressOf, type Thing } from "./things";

const BASE = ".base.json";
const NAME = /^[A-Za-z0-9][\w.-]*$/;

/** What a file held when `edit` wrote it, kept out of the way beside the files. */
interface Base {
  target: Target;
  editedAt: string;
  /** The newest change then: a later one to the same thing is a conflict. */
  lastChange: number;
  /** The change this edit became. */
  storedAs?: number;
  things: Record<string, { stored: Json | null; file: Json }>;
}

export interface OpenedThing extends Thing {
  stored: Json | null;
  file: Json;
}

export interface Edit {
  name: string;
  base: Base;
  files: Map<string, Json>;
}

const editsDir = ({ checkout }: Session): string => path.join(checkout, ".data", "edits");

export const fileOf = (session: Session, edit: string, address: string): string => path.join(editsDir(session), edit, `${address}.json`);

/** Every edit has a folder of its own, so no edit ever touches the files of another. */
function makeFolder(session: Session, stem: string): string {
  fs.mkdirSync(editsDir(session), { recursive: true });
  for (let count = 1; ; count += 1) {
    const name = `${stem}-${count}`;
    try {
      fs.mkdirSync(path.join(editsDir(session), name));
      return name;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
  }
}

export function openEdit(session: Session, things: OpenedThing[], lastChange: number): string {
  const [first] = things as [OpenedThing];
  const name = makeFolder(session, things.length === 1 && first.name !== "" ? first.name : first.kind.kind);
  for (const thing of things) {
    const file = fileOf(session, name, addressOf(thing));
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, `${JSON.stringify(thing.file, null, 2)}\n`);
  }
  const base: Base = {
    target: session.target,
    editedAt: session.now.toISOString(),
    lastChange,
    things: Object.fromEntries(things.map((thing) => [addressOf(thing), { stored: thing.stored, file: thing.file }])),
  };
  writeBase(session, name, base);
  return name;
}

function writeBase(session: Session, name: string, base: Base): void {
  fs.writeFileSync(path.join(editsDir(session), name, BASE), JSON.stringify(base));
}

export function markStored(session: Session, { name, base }: Edit, change: number): void {
  writeBase(session, name, { ...base, storedAs: change });
}

export function readEdit(session: Session, name: string): Edit {
  const base = readBase(session, name);
  if (base.storedAs !== undefined) {
    const things = Object.keys(base.things);
    throw refuse({ why: `the edit ${name} is already stored, as change ${base.storedAs}`, things, next: [commandLine(session, "edit", ...things)] });
  }
  if (base.target !== session.target) {
    const own = commandLine({ ...session, target: base.target }, "apply", name);
    throw refuse({ why: `the edit ${name} was opened on the ${base.target} database`, next: [own] });
  }
  const problems: string[] = [];
  const files = new Map<string, Json>();
  for (const address of Object.keys(base.things)) {
    const read = readJson(fileOf(session, name, address));
    if ("problem" in read) problems.push(`${address}  ${read.problem}`);
    else files.set(address, read.value);
  }
  problems.push(...strangers(session, name, base).map((address) => `${address}  this edit did not open it: run \`${commandLine(session, "edit", address)}\` and change that file`));
  if (problems.length > 0) {
    throw refuse({
      why: `the files of the edit ${name} cannot be used`,
      problems: problems.map((message) => ({ thing: "", path: "", message })),
      next: [commandLine(session, "apply", name)],
    });
  }
  return { name, base, files };
}

function readBase(session: Session, name: string): Base {
  const file = path.join(editsDir(session), name, BASE);
  if (NAME.test(name) && fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, "utf8")) as Base;
  const holding = editsHolding(session, name);
  throw refuse({
    why: holding.length > 0 ? `apply takes the name of an edit, and ${holding.length === 1 ? "one edit holds" : "these edits hold"} ${name}` : `there is no edit "${name}" in this checkout`,
    next: holding.length > 0 ? holding.map((edit) => commandLine(session, "apply", edit)) : [commandLine(session, "edit", "<thing>")],
  });
}

function editsHolding(session: Session, address: string): string[] {
  if (!fs.existsSync(editsDir(session))) return [];
  return fs.readdirSync(editsDir(session)).filter((name) => {
    const file = path.join(editsDir(session), name, BASE);
    if (!fs.existsSync(file)) return false;
    const base = JSON.parse(fs.readFileSync(file, "utf8")) as Base;
    return base.storedAs === undefined && base.target === session.target && address in base.things;
  });
}

function readJson(file: string): { value: Json } | { problem: string } {
  if (!fs.existsSync(file)) return { problem: "its file is gone; to take the thing out of the app, use `remove`" };
  try {
    return { value: JSON.parse(fs.readFileSync(file, "utf8")) as Json };
  } catch (error) {
    return { problem: `not valid JSON: ${(error as Error).message}` };
  }
}

/** Files somebody put beside the opened ones, which would otherwise be left out without a word. */
function strangers(session: Session, name: string, base: Base): string[] {
  const root = path.join(editsDir(session), name);
  const files = fs.readdirSync(root, { recursive: true, encoding: "utf8" }).filter((file) => file.endsWith(".json") && file !== BASE);
  return files.map((file) => file.replace(/\.json$/, "").split(path.sep).join("/")).filter((address) => !(address in base.things));
}
