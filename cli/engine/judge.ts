import type { Document } from "mongodb";
import type { z } from "zod";
import { CATALOG, type DatasetName } from "../datasets/catalog";
import type { DatasetIssue, IssuePath } from "../datasets/catalog-types";
import { type Checked, checkContent, checkParts, type CollectionData, readCollections, type StoredData, withPartReads } from "../datasets/checks";
import type { Manifest } from "../datasets/parts";
import { KINDS } from "../kinds";
import { fieldsOf, unknownKeys } from "../kinds/fields";
import type { CollectionKind, DatabaseSetting, DatasetKind, Json, JsonObject, Problem } from "../kinds/kind";
import { newPictureProblems } from "../kinds/pictures";
import type { ThingProblem } from "../output/answer";
import { pathText } from "./diff";
import { byHome, isSameValue, type Proposal, type ProposedThing } from "./proposal";
import { isDatasetKind, isParted, type State } from "./state";
import { addressOf, kindNamed, type Thing } from "./things";
import { worldOf } from "./world";

export interface Judged {
  problems: ThingProblem[];
  warnings: ThingProblem[];
}

const SHOWN_PER_FILE = 40;

/** Judges the change as if all of it were stored: each file's shape first, then everything the rules can say at once. */
export async function judge(state: State, proposal: Proposal): Promise<Judged> {
  const shape = proposal.things.flatMap(shapeProblems);
  if (shape.length > 0) return { problems: shape, warnings: [] };
  const [datasets, rules, warnings] = await Promise.all([datasetProblems(state, proposal), ruleProblems(state, proposal), kindWarnings(state, proposal)]);
  return { problems: onePerPlace([...rules, ...datasets.problems]), warnings: [...warnings, ...datasets.warnings] };
}

async function kindWarnings(state: State, proposal: Proposal): Promise<ThingProblem[]> {
  const world = worldOf(state, proposal);
  const found = await Promise.all(proposal.things.map(async (thing) => ((thing.after !== null && (await thing.kind.warnings?.(thing.after, thing.name, world))) || []).map((warning) => toThingProblem(thing, warning))));
  return found.flat();
}

/** What is wrong with a value before any rule can be asked: fields nobody reads, values of another type. */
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

/** Of a value no shape of a union fits, the problems of the shape it comes nearest to. */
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
  return idPaths
    .filter((path) => path.reduce<Json | undefined>((value, key) => (value as JsonObject | undefined)?.[key], after) !== name)
    .map((path) => ({ path, message: `must stay "${name}"; to rename a thing, add the new one and remove the old one` }));
}

async function ruleProblems(state: State, proposal: Proposal): Promise<ThingProblem[]> {
  const world = worldOf(state, proposal);
  const found = await Promise.all(
    proposal.things.map(async (thing) => {
      const { kind, name, before, after } = thing;
      const own = (await kind.problems?.({ verb: proposal.verb, name, before, after }, world)) ?? [];
      const pictures = proposal.verb === "apply" ? await newPictureProblems(before, after, world) : [];
      const documents = isDatasetKind(kind) || after === null ? [] : documentProblems(kind, name, { after, now: state.session.now });
      return [...own, ...pictures, ...documents].map((problem) => toThingProblem(thing, problem));
    }),
  );
  return found.flat();
}

const documentProblems = (kind: CollectionKind, name: string, { after, now }: { after: Json; now: Date }): Problem[] =>
  kind.documents.toDocuments(after, name, now).flatMap((document) => documentIssues(kind, document));

export function documentIssues({ documents }: CollectionKind, document: Document): Problem[] {
  const result = documents.schema.safeParse(document);
  const which = documents.key.map((field) => String(document[field])).join(" ");
  return result.success ? [] : result.error.issues.map((issue) => ({ path: [], message: `the server could not read ${which}: ${pathText(issue.path)} ${issue.message}` }));
}

async function datasetProblems(state: State, proposal: Proposal): Promise<Judged> {
  const groups = byHome(proposal.things).flatMap((group) => {
    const kind = group[0]?.kind;
    return kind !== undefined && isDatasetKind(kind) ? [{ dataset: kind.dataset, things: group }] : [];
  });
  if (groups.length === 0) return { problems: [], warnings: [] };
  const names = groups.map(({ dataset }) => dataset);
  const data = new Map<DatasetName, Json>();
  const misfits: ThingProblem[] = [];
  for (const { dataset, things } of groups) {
    const before = await state.data(dataset);
    data.set(dataset, putAll(before, things));
    misfits.push(...misfitProblems(dataset, things, { before, after: putAll(before, things) }));
  }
  if (misfits.length > 0) return { problems: misfits, warnings: [] };
  const stored = await storedForChecks(state, names);
  for (const [dataset, next] of data) stored[dataset] = asStored(dataset, next);
  const collections = await collectionsForChecks(state, names);
  const checks = [...data].map(([dataset, next]) => checkDataset(dataset, next, { stored, collections }));
  const locate = (issue: DatasetIssue): Promise<ThingProblem> => locateIssue(issue, async (dataset) => data.get(dataset) ?? state.data(dataset));
  return {
    problems: await Promise.all(checks.flatMap(({ issues }) => issues).map(locate)),
    warnings: await Promise.all(checks.flatMap(({ warnings }) => warnings).map(locate)),
  };
}

/** What the slices would store must be what each file says, and must leave every other thing as it is. */
function misfitProblems(dataset: DatasetName, things: readonly ProposedThing[], data: { before: Json; after: Json }): ThingProblem[] {
  const valueIn = (all: Json, { kind, name }: Thing): Json | null => (isDatasetKind(kind) ? (kind.slice.list(all).find((each) => each.name === name)?.value ?? null) : null);
  const lost = things.filter((thing) => !isSameValue(valueIn(data.after, thing), thing.after)).map((thing) => toThingProblem(thing, { path: [], message: `would be stored as ${JSON.stringify(valueIn(data.after, thing))}: name each thing it stands for once, and no other` }));
  const changed = new Set(things.map(addressOf));
  const others = KINDS.filter(isDatasetKind)
    .filter((kind) => kind.dataset === dataset && kind.slice.isOrder !== true)
    .flatMap((kind) => kind.slice.list(data.before).map(({ name, value }) => ({ kind, name, value })))
    .filter((other) => !changed.has(addressOf(other)) && !isSameValue(valueIn(data.after, other), other.value));
  return [...lost, ...others.map((other) => ({ thing: things.map(addressOf).join(", "), path: "", message: `would also change ${addressOf(other)}; keep its place as \`edit\` wrote it` }))];
}

export function putAll(data: Json, things: readonly ProposedThing[]): Json {
  return things.reduce((next, { kind, name, after }) => (isDatasetKind(kind) ? kind.slice.put(next, { name, value: after }) : next), data);
}

const asFiles = (data: Json): Array<{ file: string; data: Json }> => Object.entries((data ?? {}) as JsonObject).map(([file, value]) => ({ file, data: value }));

/** A parted dataset as the checks read it: its manifest with each part's data in it. */
const asStored = (dataset: DatasetName, data: Json): unknown =>
  isParted(dataset) ? { parts: asFiles(data).map(({ file, data: part }) => ({ key: file, partId: file, data: part })) } : data;

function checkDataset(dataset: DatasetName, data: Json, { stored, collections }: { stored: StoredData; collections: CollectionData }): Checked {
  return isParted(dataset) ? checkParts(CATALOG, dataset, asFiles(data), stored, collections) : checkContent(CATALOG, dataset, data, stored, collections);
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

export function collectionsForChecks(state: State, names: readonly DatasetName[]): Promise<CollectionData> {
  return readCollections(CATALOG, names, async (_key, spec) => {
    const documents = await state.database(spec.database as DatabaseSetting).collection(spec.name).find({}, { projection: spec.projection }).toArray();
    return spec.splitExpired === undefined ? documents : spec.splitExpired(documents as never, state.session.now).served;
  });
}

/** A path may also name a thing that is missing: then it ends at the name. */
const isThingOf = ({ slice }: DatasetKind, { name, path }: { name: string; path: IssuePath }, data: Json): boolean =>
  name === "" || slice.list(data).some((thing) => thing.name === name) || (path.length === 0 && kindNamed(name) === null);

/** Names the thing and the field a problem of a whole dataset is in, or leaves the dataset's own path when it is in none. */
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

function onePerPlace(problems: ThingProblem[]): ThingProblem[] {
  return problems.filter((problem, i) => problems.findIndex((other) => other.thing === problem.thing && other.path === problem.path && isSameValue(other.message, problem.message)) === i);
}
