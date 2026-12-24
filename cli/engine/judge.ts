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
import { isSame, pathText } from "./diff";
import { documentChanges, keyOf } from "./documents";
import { byHome, type Proposal, type ProposedThing } from "./proposal";
import { asJson, isDatasetKind, isParted, type State } from "./state";
import { addressOf, kindNamed, type Thing } from "./things";
import { SilentHost, worldOf } from "./world";

export interface Judged {
  problems: ThingProblem[];
  warnings: ThingProblem[];
}

const SHOWN_PER_FILE = 40;

export async function judge(state: State, proposal: Proposal): Promise<Judged> {
  const shape = proposal.things.flatMap(shapeProblems);
  if (shape.length > 0) return { problems: shape, warnings: [] };
  const [datasets, rules, warnings] = await Promise.all([datasetProblems(state, proposal), ruleProblems(state, proposal), kindWarnings(state, proposal)]);
  return { problems: onePerPlace([...rules.problems, ...datasets.problems]), warnings: [...rules.warnings, ...warnings, ...datasets.warnings] };
}

async function kindWarnings(state: State, proposal: Proposal): Promise<ThingProblem[]> {
  const world = worldOf(state, proposal);
  const found = await Promise.all(
    proposal.things.map(async (thing) => {
      const { kind, name, before, after } = thing;
      const own = after === null ? [] : ((await kind.warnings?.(after, name, world, before)) ?? []);
      return [...own, ...(await deletedFieldWarnings(state, thing))].map((warning) => toThingProblem({ kind, name, after: null }, warning));
    }),
  );
  return found.flat();
}

async function deletedFieldWarnings(state: State, thing: ProposedThing): Promise<Problem[]> {
  if (isDatasetKind(thing.kind)) return [];
  const changes = await documentChanges(state, thing);
  return changes.flatMap((change) =>
    change.sign === "-" && change.unshown ? [{ path: [], message: `the stored document ${change.unshown.key.join(" ")} also holds ${Object.keys(change.unshown.fields).join(", ")}, which this CLI does not show; it goes too, and undo brings it back` }] : [],
  );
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
    /** What undo puts back passed when it was stored, so a repair waits for no other host. */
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
      unlessSilent(newPictureProblems(before, after, world)),
      isDatasetKind(kind) || after === null ? [] : documentProblems(state, kind, { name, before, after }),
    ]);
    return found.flatMap((problems) => problems ?? []).map((problem) => toThingProblem(thing, problem));
  });
  return { problems: [...(await Promise.all(judged)).flat(), ...sharedDocuments(state, proposal)], warnings };
}

const documentName = (kind: CollectionKind, document: Document): string => keyOf(kind, document).join(" ");

async function documentProblems(state: State, kind: CollectionKind, { name, before, after }: { name: string; before: Json | null; after: Json }): Promise<Problem[]> {
  const { documents } = kind;
  const wanted = documents.toDocuments(after, name, state.session.now);
  const readBack = asJson(documents.toValue(wanted, name));
  const added = (await documentChanges(state, { kind, name, before, after })).flatMap((change) => (change.sign === "+" ? [change.document] : []));
  const taken = added.length === 0 ? [] : await state.find(documents, { $or: added.map((document) => Object.fromEntries(documents.key.map((field) => [field, document[field]]))) });
  return [
    ...wanted.flatMap((document) => documentIssues(kind, document)),
    ...(isSame(readBack, after) ? [] : [{ path: [], message: `would be read back otherwise than the file says: ${JSON.stringify(readBack)}` }]),
    ...taken.map((document) => ({ path: [], message: `would be stored as ${documentName(kind, document)}, which ${addressOf({ kind, name: documents.nameOf(document) })} holds: give it another id` })),
  ];
}

/** Two things of one change that would both be stored as the same document. */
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
    warnings: (await Promise.all(checks.flatMap(({ warnings }) => warnings).map(locate))).map(withoutValue),
  };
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
  return things.reduce((next, { kind, name, after, among }) => (isDatasetKind(kind) ? kind.slice.put(next, { name, value: after, ...(among && { among }) }) : next), data);
}

const asFiles = (data: Json): Array<{ file: string; data: Json }> => Object.entries((data ?? {}) as JsonObject).map(([file, value]) => ({ file, data: value }));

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
    const documents = await state.find({ database: spec.database as DatabaseSetting, collection: spec.name }, {}, { projection: spec.projection });
    return spec.splitExpired === undefined ? documents : spec.splitExpired(documents as never, state.session.now).served;
  });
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

/** The value beside a warning would read as the one that is stored, or as the one to change. */
export const withoutValue = ({ thing, path, message }: ThingProblem): ThingProblem => ({ thing, path, message });

function onePerPlace(problems: ThingProblem[]): ThingProblem[] {
  return problems.filter((problem, i) => problems.findIndex((other) => other.thing === problem.thing && other.path === problem.path && isSame(other.message, problem.message)) === i);
}
