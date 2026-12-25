import { CATALOG, type DatasetName } from "../datasets/catalog";
import { checkStored } from "../datasets/checks";
import { readersOf } from "../datasets/readers";
import type { Json, Kind, NamedValue, Problem } from "../kinds/kind";
import { fieldsOf, unknownKeys } from "../kinds/fields";
import type { ThingProblem } from "../output/answer";
import { pathText } from "./diff";
import { collectionsForChecks, documentIssues, type Judged, locateIssue, schemaProblems, withoutValue } from "./judge";
import { isDatasetKind, isParted, type State } from "./state";
import { addressOf, closedBecause } from "./things";
import { worldOf } from "./world";

export interface StoredJudged extends Judged {
  checked: string[];
  missing: string[];
  over: string[];
}

const isSameProblem = (one: ThingProblem, other: ThingProblem): boolean => one.thing === other.thing && one.path === other.path && one.message === other.message;

async function valuesOf(state: State, kind: Kind): Promise<Array<NamedValue<Json>>> {
  if (!isDatasetKind(kind) || !isParted(kind.dataset)) return (await state.list(kind)).filter(({ name }) => closedBecause({ kind, name }, state.session) === null);
  return kind.slice.list(await state.data(kind.dataset));
}

async function unreadable(state: State, kind: Kind): Promise<ThingProblem[]> {
  if (isDatasetKind(kind)) return [];
  const { documents } = kind;
  const stored = await state.documents(documents, documents.filter());
  return stored
    .filter((document) => closedBecause({ kind, name: documents.nameOf(document) }, state.session) === null)
    .flatMap((document) => documentIssues(kind, document).map(({ path, message }) => ({ thing: addressOf({ kind, name: documents.nameOf(document) }), path: pathText(path), message })));
}

async function fileProblems(state: State, kind: Kind): Promise<{ count: number; stored: number; problems: ThingProblem[]; warnings: ThingProblem[] }> {
  const things = await valuesOf(state, kind);
  const world = worldOf(state, { things: [] });
  const told = (name: string, found: readonly Problem[]): ThingProblem[] => found.map(({ path, message }) => ({ thing: addressOf({ kind, name }), path: pathText(path), message }));
  const judged = await Promise.all(
    things.map(async ({ name, value }) => {
      const fields = fieldsOf(kind, name);
      const shape = [...unknownKeys(fields, value), ...schemaProblems(fields, value)];
      const warnings = told(name, (await kind.warnings?.(value, name, world)) ?? []);
      const broken = shape.length > 0 ? [] : told(name, (await kind.problems?.({ name, before: value, after: value }, world)) ?? []);
      return { warnings, problems: [...told(name, shape), ...broken.filter((problem) => !warnings.some((warning) => isSameProblem(warning, problem)))] };
    }),
  );
  return {
    count: things.length,
    stored: (await state.list(kind)).length,
    problems: [...judged.flatMap(({ problems }) => problems), ...(await unreadable(state, kind))],
    warnings: judged.flatMap(({ warnings }) => warnings),
  };
}

export async function judgeStored(state: State, kinds: readonly Kind[]): Promise<StoredJudged> {
  const files = await Promise.all(kinds.map(async (kind) => ({ kind, ...(await fileProblems(state, kind)) })));
  const datasets = [...new Set(kinds.filter(isDatasetKind).map(({ dataset }) => dataset))];
  const readers = readersOf(CATALOG, { datasets, collections: [] }) as DatasetName[];
  const collections = await collectionsForChecks(state, [...datasets, ...readers]);
  const found = await checkStored(state.database("MONGO_CONTENT_DB_NAME"), CATALOG, datasets, async (key) => collections[key]);
  const locate = (issue: Parameters<typeof locateIssue>[0]): Promise<ThingProblem> => locateIssue(issue, (dataset: DatasetName) => state.data(dataset));
  const located = await Promise.all(found.issues.map(locate));
  const own = files.flatMap(({ problems }) => problems);
  const isTold = (problem: ThingProblem): boolean => own.some((each) => isSameProblem(each, problem));
  return {
    checked: files.filter(({ count }) => count > 0).map(({ kind, count }) => `${kind.kind}  ${count === 1 ? "1 thing" : `${count} things`}`),
    missing: files.filter(({ count, stored }) => count === 0 && stored === 0).map(({ kind }) => kind.kind),
    over: files.filter(({ count, stored }) => count === 0 && stored > 0).map(({ kind }) => kind.kind),
    problems: [...own, ...located.filter((problem) => !isTold(problem))],
    warnings: [...files.flatMap(({ warnings }) => warnings), ...(await Promise.all((found.warnings ?? []).map(locate))).map(withoutValue)],
  };
}
