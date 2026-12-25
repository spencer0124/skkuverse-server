import type { Document } from "mongodb";
import type { z } from "zod";
import { CATALOG, type DatasetName } from "../datasets/catalog";
import type { DatasetIssue, IssuePath } from "../datasets/catalog-types";
import { type Checked, checkContent, checkParts, type CollectionData, type StoredData, withPartReads } from "../datasets/checks";
import type { Manifest } from "../datasets/parts";
import { readersOf, withReadersChecked } from "../datasets/readers";
import { KINDS } from "../kinds";
import { fieldsOf, unknownKeys } from "../kinds/fields";
import type { CollectionKind, DatabaseSetting, DatasetKind, Json, JsonObject, Problem } from "../kinds/kind";
import { newTextProblems } from "../kinds/new-texts";
import { newPictureProblems } from "../kinds/pictures";
import { Stop, type ThingProblem } from "../output/answer";
import { isSame, pathText } from "./diff";
import { type DocumentChange, documentChanges, documentName, withChanges } from "./documents";
import { byHome, type Proposal, type ProposedThing } from "./proposal";
import { asJson, isDatasetKind, isParted, type State } from "./state";
import { addressOf, kindNamed, type Thing } from "./things";
import { SilentHost, worldOf } from "./world";

export interface Judged {
  problems: ThingProblem[];
  warnings: ThingProblem[];
}

const RULES = withReadersChecked(CATALOG);

const SHOWN_PER_FILE = 40;
const SHOWN_PER_WARNING = 3;

export async function judge(state: State, proposal: Proposal): Promise<Judged> {
  const shape = proposal.things.flatMap(shapeProblems);
  if (shape.length > 0) return { problems: shape, warnings: [] };
  const unshown = await unshownDocuments(state, proposal);
  if (unshown.length > 0) return { problems: unshown, warnings: [] };
  const [datasets, rules, warnings, forGood] = await Promise.all([
    datasetProblems(state, proposal),
    ruleProblems(state, proposal),
    kindWarnings(state, proposal),
    warningsOfNoWayBack(state, proposal),
  ]);
  const hidden = await hiddenFieldWarnings(state, proposal, forGood.length === 0);
  return { problems: onePerPlace([...rules.problems, ...datasets.problems]), warnings: [...rules.warnings, ...warnings, ...hidden, ...datasets.warnings, ...forGood] };
}

const shortList = (texts: readonly string[]): string => [...texts.slice(0, SHOWN_PER_WARNING), ...(texts.length > SHOWN_PER_WARNING ? [`and ${texts.length - SHOWN_PER_WARNING} more`] : [])].join("; ");

/** Only what refuses, without the warnings. */
export async function problemsOf(state: State, proposal: Proposal): Promise<ThingProblem[]> {
  return problemsIn(proposal, () => [datasetProblems(state, proposal), ruleProblems(state, proposal)]);
}

/** What the undo of a change would be refused for, were the change stored. */
async function undoProblems(state: State, proposal: Proposal): Promise<ThingProblem[]> {
  const back: Proposal = { verb: "undo", things: proposal.things.map(({ kind, name, before, after }) => ({ kind, name, before: after, after: before })) };
  return problemsIn(back, () => [datasetProblems(state, proposal, true), ruleProblems(state, back)]);
}

async function problemsIn({ things }: Proposal, judged: () => [Promise<Judged>, Promise<Judged>]): Promise<ThingProblem[]> {
  const shape = things.flatMap(shapeProblems);
  if (shape.length > 0) return shape;
  try {
    const [datasets, rules] = await Promise.all(judged());
    return onePerPlace([...rules.problems, ...datasets.problems]);
  } catch (error) {
    if (error instanceof Stop) return [{ thing: "", path: "", message: error.details.why }];
    throw error;
  }
}

export const NO_WAY_BACK = "undo could not put back what this replaces";

async function warningsOfNoWayBack(state: State, proposal: Proposal): Promise<ThingProblem[]> {
  const own = new Set(proposal.things.map(addressOf));
  const [first = ""] = own;
  const textsByThing = new Map<string, string[]>();
  for (const { thing, path, message } of await undoProblems(state, proposal)) {
    const at = own.has(thing) ? thing : first;
    const text = [at === thing ? "" : thing, path, message].filter(Boolean).join(" ");
    textsByThing.set(at, [...(textsByThing.get(at) ?? []), text]);
  }
  return [...textsByThing].map(([thing, texts]) => ({ thing, path: "", message: `${NO_WAY_BACK}: ${shortList(texts)}` }));
}

/** A file stands for every document of its thing: one that it does not show would change unseen. */
async function unshownDocuments(state: State, { things }: Proposal): Promise<ThingProblem[]> {
  const found = things.map(async (thing): Promise<ThingProblem[]> => {
    const { kind, name, before } = thing;
    if (isDatasetKind(kind)) return [];
    const { documents } = kind;
    const shown = new Set((before === null ? [] : documents.toDocuments(before, name, state.session.now)).map((document) => documentName(kind, document)));
    const names = (await state.documents(documents, documents.filter(name))).map((document) => documentName(kind, document));
    return [...new Set(names)].flatMap((each) => {
      const count = names.filter((other) => other === each).length;
      if (count === 1 && shown.has(each)) return [];
      const what = count === 1 ? `the stored document ${each} is not in its file` : `${count} stored documents are ${each}, and its file shows only one`;
      return [toThingProblem({ kind, name, after: null }, { path: [], message: `${what}, so a change would touch what nobody sees: put the database right first` })];
    });
  });
  return (await Promise.all(found)).flat();
}

async function kindWarnings(state: State, proposal: Proposal): Promise<ThingProblem[]> {
  const world = worldOf(state, proposal);
  const found = await Promise.all(
    proposal.things.map(async ({ kind, name, before, after }) => {
      const own = after === null ? [] : ((await kind.warnings?.(after, name, world, before)) ?? []);
      return own.map((warning) => toThingProblem({ kind, name, after: null }, warning));
    }),
  );
  return found.flat();
}

async function hiddenFieldWarnings(state: State, { things }: Proposal, canUndo: boolean): Promise<ThingProblem[]> {
  const found = things.map(async (thing) => {
    const changes = isDatasetKind(thing.kind) ? [] : await documentChanges(state, thing);
    return changes.flatMap(({ sign, hiddenFields }) => {
      if (hiddenFields === undefined) return [];
      const holds = `the stored document ${hiddenFields.key.join(" ")} also holds ${Object.keys(hiddenFields.fields).join(", ")}, which its file does not show${sign === "~" ? " whole" : ""}`;
      return [toThingProblem({ ...thing, after: null }, { path: [], message: `${holds}; it goes too, and ${canUndo ? "undo brings it back" : "only the log keeps it"}` })];
    });
  });
  return (await Promise.all(found)).flat();
}

export function shapeProblems(thing: ProposedThing): ThingProblem[] {
  const { kind, name, after } = thing;
  if (after === null) return kind.alwaysThere === undefined ? [] : [toThingProblem(thing, { path: [], message: `can never be removed: ${kind.alwaysThere}` })];
  const found = [...unknownKeys(fieldsOf(kind, name), after), ...schemaProblems(fieldsOf(kind, name), after)];
  const problems = found.length > 0 ? found : nameProblems(thing, after);
  const more = problems.length > SHOWN_PER_FILE ? [{ path: [], message: `and ${problems.length - SHOWN_PER_FILE} more problems` }] : [];
  return [...problems.slice(0, SHOWN_PER_FILE), ...more].map((problem) => toThingProblem(thing, problem));
}

export function schemaProblems(schema: z.ZodType, value: Json): Problem[] {
  const result = schema.safeParse(value);
  return result.success ? [] : result.error.issues.flatMap((issue) => issueProblems(issue));
}

function issueProblems(issue: z.core.$ZodIssue, at: IssuePath = []): Problem[] {
  const path = [...at, ...issue.path];
  if (issue.code === "unrecognized_keys") return [];
  if (issue.code !== "invalid_union" || issue.errors.length === 0) return [{ path, message: issue.message }];
  const shapes = issue.errors.map((issues) => issues.flatMap((each) => issueProblems(each, path)));
  return shapes.reduce((nearest, each) => (each.length < nearest.length ? each : nearest));
}

function nameProblems({ kind, name }: ProposedThing, after: Json): Problem[] {
  if (!isDatasetKind(kind)) return [];
  const { idPaths = [] } = kind.slice;
  const own = CATALOG.datasets[kind.dataset].parts?.keyOf(after as never) ?? name;
  return [
    ...(own === name ? [] : [{ path: [], message: `the file holds ${kind.kind}/${own}, and would be served in place of ${name}` }]),
    ...idPaths
      .filter((path) => path.reduce<Json | undefined>((value, key) => (value as JsonObject | undefined)?.[key], after) !== name)
      .map((path) => ({ path, message: `must stay "${name}"; to rename a thing, add the new one and remove the old one` })),
  ];
}

async function ruleProblems(state: State, proposal: Proposal): Promise<Judged> {
  const world = worldOf(state, proposal);
  const warnings: ThingProblem[] = [];
  const judged = proposal.things.map(async (thing): Promise<ThingProblem[]> => {
    const { kind, name, before, after } = thing;
    const change = { name, before, after };
    const unlessSilent = async (problems: Promise<Problem[] | undefined>): Promise<Problem[]> => {
      try {
        return (await problems) ?? [];
      } catch (error) {
        if (proposal.verb !== "undo" || !(error instanceof SilentHost)) throw error;
        warnings.push(toThingProblem({ kind, name, after: null }, { path: [], message: `${error.host} did not answer, so what it knows of this was not checked` }));
        return [];
      }
    };
    const found = await Promise.all([
      unlessSilent(Promise.resolve(kind.problems?.(change, world))),
      proposal.verb === "apply" ? kind.editProblems?.(change, world) : [],
      proposal.verb === "apply" && kind.isCopied !== true ? newTextProblems(before, after) : [],
      unlessSilent(newPictureProblems(before, after, world)),
      isDatasetKind(kind) ? [] : documentProblems(state, kind, thing),
    ]);
    return found.flatMap((problems) => problems ?? []).map((problem) => toThingProblem(thing, problem));
  });
  return { problems: [...(await Promise.all(judged)).flat(), ...sharedDocuments(state, proposal)], warnings };
}

async function documentProblems(state: State, kind: CollectionKind, thing: ProposedThing): Promise<Problem[]> {
  const { name, after } = thing;
  const { documents } = kind;
  const wanted = after === null ? [] : documents.toDocuments(after, name, state.session.now);
  const changes = await documentChanges(state, thing);
  const left = withChanges(await state.documents(documents, documents.filter(name)), changes);
  const readBack = left.length === 0 ? null : asJson(documents.toValue(left, name));
  const added = changes.flatMap((change) => (change.sign === "+" ? [change.document] : []));
  const taken = added.length === 0 ? [] : await state.find(documents, { $or: added.map((document) => Object.fromEntries(documents.key.map((field) => [field, document[field]]))) });
  return [
    ...wanted.flatMap((document) => documentIssues(kind, document)),
    ...(isSame(readBack, after) ? [] : [{ path: [], message: `would be read back otherwise than the file says: ${JSON.stringify(readBack)}` }]),
    ...taken.map((document) => ({ path: [], message: `would be stored as ${documentName(kind, document)}, which ${addressOf({ kind, name: documents.nameOf(document) })} holds: give it another id` })),
  ];
}

function sharedDocuments({ session }: State, { things }: Proposal): ThingProblem[] {
  const holders = new Map<string, ProposedThing>();
  return things.flatMap((thing) => {
    const { kind, name, after } = thing;
    if (isDatasetKind(kind) || after === null) return [];
    return kind.documents.toDocuments(after, name, session.now).flatMap((document) => {
      const key = `${kind.kind} ${documentName(kind, document)}`;
      const holder = holders.get(key);
      holders.set(key, holder ?? thing);
      return holder === undefined || holder === thing ? [] : [toThingProblem(thing, { path: [], message: `would be stored as ${documentName(kind, document)}, as ${addressOf(holder)} would: give one of them another id` })];
    });
  });
}

export function documentIssues(kind: CollectionKind, document: Document): Problem[] {
  const result = kind.documents.schema.safeParse(document);
  return result.success ? [] : result.error.issues.map((issue) => ({ path: [], message: `the server could not read ${documentName(kind, document)}: ${pathText(issue.path)} ${issue.message}` }));
}

/** What the rules read: every dataset, and the plain collections they name. */
interface Readable {
  stored: StoredData;
  collections: CollectionData;
}

/** What the change would break, or, on the way back, what its undo would: then it is stored, and the data returns to what it is now. */
async function datasetProblems(state: State, proposal: Proposal, isWayBack = false): Promise<Judged> {
  const groups = byHome(proposal.things).flatMap((group) => {
    const kind = group[0]?.kind;
    return kind !== undefined && isDatasetKind(kind) ? [{ dataset: kind.dataset, things: group }] : [];
  });
  const changed = groups.map(({ dataset }) => dataset);
  const changedCollections = await collectionChanges(state, proposal);
  const readers = readersOf(CATALOG, { datasets: changed, collections: [...changedCollections.keys()] }) as DatasetName[];
  if (changed.length + readers.length === 0) return { problems: [], warnings: [] };
  const [unchanged, replaced] = [new Map<DatasetName, Json>(), new Map<DatasetName, Json>()];
  const misfits: ThingProblem[] = [];
  for (const { dataset, things } of groups) {
    const [before, after] = [await state.data(dataset), putAll(await state.data(dataset), things)];
    unchanged.set(dataset, before);
    replaced.set(dataset, after);
    misfits.push(...misfitProblems(dataset, things, { before, after }));
  }
  if (misfits.length > 0) return { problems: isWayBack ? [] : misfits, warnings: [] };
  const names = [...changed, ...readers];
  const [stored, collections] = [await storedForChecks(state, names), await collectionsForChecks(state, names)];
  const storedWith = (data: ReadonlyMap<DatasetName, Json>): StoredData => ({ ...stored, ...Object.fromEntries([...data].map(([dataset, value]) => [dataset, asStored(dataset, value)])) });
  const untouched: Readable = { stored: storedWith(unchanged), collections };
  const changedToo: Readable = {
    stored: storedWith(replaced),
    collections: Object.fromEntries(Object.entries(collections).map(([key, documents]) => [key, withChanges(documents as Document[], changedCollections.get(key) ?? [])])),
  };
  const [data, now, next] = isWayBack ? [unchanged, changedToo, untouched] : [replaced, untouched, changedToo];
  const checks = [...data].map(([dataset, value]) => checkDataset(dataset, value, next));
  const own = checks.flatMap(({ issues }) => issues);
  const told = new Set(own.map(placeOf));
  const onlyWarned = new Set(checks.flatMap(({ warnings }) => warnings).map(({ message }) => message));
  const broken = (await Promise.all(readers.map((reader) => newlyBroken(state, reader, { now, next })))).flat().filter((issue) => !told.has(placeOf(issue)) && !onlyWarned.has(issue.message));
  const locate = (issue: DatasetIssue): Promise<ThingProblem> => locateIssue(issue, async (dataset) => data.get(dataset) ?? state.data(dataset));
  return {
    problems: await Promise.all([...own, ...broken].map(locate)),
    warnings: (await Promise.all(checks.flatMap(({ warnings }) => warnings).map(locate))).map(withoutValue),
  };
}

const placeOf = ({ dataset, path }: DatasetIssue): string => JSON.stringify([dataset, path]);

/** What a dataset's own rules refuse once something they read has changed, and did not refuse before. */
async function newlyBroken(state: State, reader: DatasetName, { now, next }: { now: Readable; next: Readable }): Promise<DatasetIssue[]> {
  if ((await state.dataset(reader)) === null) return [];
  const data = await state.data(reader);
  const { issues } = checkDataset(reader, data, next);
  if (issues.length === 0) return [];
  const known = new Set(checkDataset(reader, data, now).issues.map((issue) => JSON.stringify(issue)));
  return issues.filter((issue) => !known.has(JSON.stringify(issue)));
}

/** By their keys in the catalog, the collections that rules read and this change writes. */
async function collectionChanges(state: State, { things }: Proposal): Promise<Map<string, DocumentChange[]>> {
  const found = new Map<string, DocumentChange[]>();
  for (const thing of things) {
    const { kind } = thing;
    if (isDatasetKind(kind)) continue;
    const { database, collection } = kind.documents;
    const keys = Object.entries(CATALOG.collections).flatMap(([key, spec]) => (spec.database === database && spec.name === collection ? [key] : []));
    for (const key of keys) found.set(key, [...(found.get(key) ?? []), ...(await documentChanges(state, thing))]);
  }
  return found;
}

function misfitProblems(dataset: DatasetName, things: readonly ProposedThing[], data: { before: Json; after: Json }): ThingProblem[] {
  const valueIn = (all: Json, { kind, name }: Thing): Json | null => (isDatasetKind(kind) ? (kind.slice.list(all).find((each) => each.name === name)?.value ?? null) : null);
  const lost = things.filter((thing) => !isSame(valueIn(data.after, thing), thing.after)).map((thing) => toThingProblem(thing, { path: [], message: `would be stored as ${JSON.stringify(valueIn(data.after, thing))}: name each thing it stands for once, and no other` }));
  const changed = new Set(things.map(addressOf));
  const others = KINDS.filter(isDatasetKind)
    .filter((kind) => kind.dataset === dataset && kind.slice.isOrder !== true)
    .flatMap((kind) => kind.slice.list(data.before).map(({ name, value }) => ({ kind, name, value })))
    .filter((other) => !changed.has(addressOf(other)) && !isSame(valueIn(data.after, other), other.value));
  return [...lost, ...others.map((other) => ({ thing: things.map(addressOf).join(", "), path: "", message: `would also change ${addressOf(other)}; keep its place as \`edit\` wrote it` }))];
}

export function putAll(data: Json, things: readonly ProposedThing[]): Json {
  return things.reduce((next, { kind, name, after, listOrder }) => (isDatasetKind(kind) ? kind.slice.put(next, { name, value: after, ...(listOrder && { listOrder }) }) : next), data);
}

const asFiles = (data: Json): Array<{ file: string; data: Json }> => Object.entries((data ?? {}) as JsonObject).map(([file, value]) => ({ file, data: value }));

const asStored = (dataset: DatasetName, data: Json): unknown =>
  isParted(dataset) ? { parts: asFiles(data).map(({ file, data: part }) => ({ key: file, partId: file, data: part })) } : data;

function checkDataset(dataset: DatasetName, data: Json, { stored, collections }: Readable): Checked {
  return isParted(dataset) ? checkParts(RULES, dataset, asFiles(data), stored, collections) : checkContent(RULES, dataset, data, stored, collections);
}

async function storedForChecks(state: State, names: readonly DatasetName[]): Promise<StoredData> {
  const filled = withPartReads(CATALOG, names);
  const datasets = Object.keys(CATALOG.datasets) as DatasetName[];
  const entries = await Promise.all(
    datasets.map(async (name) => {
      const document = await state.dataset(name);
      if (document === null) return [];
      return [[name, filled.has(name) ? asStored(name, await state.data(name)) : (document.data as Manifest)] as const];
    }),
  );
  return Object.fromEntries(entries.flat());
}

export async function collectionsForChecks(state: State, names: readonly DatasetName[]): Promise<CollectionData> {
  const keys = new Set(names.flatMap((name) => ("collections" in CATALOG.datasets[name] ? (CATALOG.datasets[name].collections ?? []) : [])));
  const entries = [...keys].map(async (key) => {
    const { database, name, projection } = CATALOG.collections[key as keyof typeof CATALOG.collections];
    return [key, await state.documents({ database: database as DatabaseSetting, collection: name }, {}, projection)] as const;
  });
  return Object.fromEntries(await Promise.all(entries));
}

const isThingOf = ({ slice }: DatasetKind, { name, path }: { name: string; path: IssuePath }, data: Json): boolean =>
  name === "" || slice.list(data).some((thing) => thing.name === name) || (path.length === 0 && kindNamed(name) === null);

export async function locateIssue({ dataset, path, message }: DatasetIssue, dataOf: (dataset: DatasetName) => Promise<Json>): Promise<ThingProblem> {
  const data = await dataOf(dataset as DatasetName);
  for (const kind of KINDS) {
    if (!isDatasetKind(kind) || kind.dataset !== dataset) continue;
    const found = kind.slice.locate(data, path);
    if (found !== null && isThingOf(kind, found, data)) return toThingProblem({ kind, name: found.name, after: null }, { path: found.path, message });
  }
  return { thing: "", path: `${dataset} ${pathText(path)}`.trim(), message };
}

export function toThingProblem(thing: Pick<ProposedThing, "kind" | "name" | "after">, { path, message }: Problem): ThingProblem {
  const now = path.reduce<Json | undefined>((value, key) => (value !== null && typeof value === "object" ? (value as Record<PropertyKey, Json>)[key] : undefined), thing.after ?? undefined);
  const isShort = now !== undefined && (now === null || typeof now !== "object");
  return { thing: addressOf(thing), path: pathText(path), message, ...(isShort && { now }) };
}

export const withoutValue = ({ thing, path, message }: ThingProblem): ThingProblem => ({ thing, path, message });

function onePerPlace(problems: ThingProblem[]): ThingProblem[] {
  return problems.filter((problem, i) => problems.findIndex((other) => other.thing === problem.thing && other.path === problem.path && isSame(other.message, problem.message)) === i);
}
