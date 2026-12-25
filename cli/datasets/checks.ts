import type { Db } from "mongodb";
import type { z } from "zod";
import type { Catalog, CheckContext, CollectionSpec, DatasetEntry, DatasetIssue, IssuePath, PartsSpec, Reference } from "./catalog-types";
import { type Manifest, type Part, readParts } from "./parts";

const DATASETS = "datasets";

export type StoredData = Record<string, unknown>;
export type CollectionData = Record<string, unknown>;

export interface Checked {
  issues: DatasetIssue[];
  warnings: DatasetIssue[];
}

export interface PartFile {
  file: string;
  data: unknown;
}

export type ReadCollection = (key: string, spec: CollectionSpec) => Promise<unknown>;

interface ContentContext {
  name: string;
  parsed: unknown;
  stored: StoredData;
  collections?: CollectionData;
}

type FilledManifest = { parts: Array<{ key: string; partId: string; data?: unknown }> };

const byKey = (a: { key: string }, b: { key: string }): number => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);

function zodIssues(dataset: string, error: z.ZodError): DatasetIssue[] {
  return error.issues.map((issue) => ({ dataset, path: issue.path, message: issue.message }));
}

function onePerPath(issues: DatasetIssue[]): DatasetIssue[] {
  const seen = new Set<string>();
  return issues.filter((issue) => {
    const key = `${issue.dataset}\u0000${issue.path.join("\u0000")}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function entryOf(catalog: Catalog, name: string): DatasetEntry {
  const entry = catalog.datasets[name];
  if (!entry) throw new Error(`unknown dataset "${name}" (known: ${Object.keys(catalog.datasets).join(", ")})`);
  return entry;
}

const parsedBySchema = new WeakMap<z.ZodType, WeakMap<object, z.ZodSafeParseResult<unknown>>>();

/** Several rules read one dataset, and one judgement parses it before and after the change. */
function parseOnce<T>(schema: z.ZodType<T>, data: unknown): z.ZodSafeParseResult<T> {
  if (typeof data !== "object" || data === null) return schema.safeParse(data);
  const known = parsedBySchema.get(schema) ?? new WeakMap<object, z.ZodSafeParseResult<unknown>>();
  parsedBySchema.set(schema, known);
  const result = known.get(data) ?? schema.safeParse(data);
  known.set(data, result);
  return result as z.ZodSafeParseResult<T>;
}

function parsedParts({ schema }: PartsSpec<unknown>, manifest: FilledManifest): unknown[] | null {
  if (!Array.isArray(manifest.parts) || manifest.parts.some((entry) => entry.data === undefined)) return null;
  const results = [...manifest.parts].sort(byKey).map((entry) => parseOnce(schema, entry.data));
  return results.every((result) => result.success) ? results.map((result) => result.data) : null;
}

function parsedStored(catalog: Catalog, name: string, stored: StoredData): unknown {
  if (stored[name] === undefined) return null;
  const entry = entryOf(catalog, name);
  if (entry.parts) return parsedParts(entry.parts, stored[name] as FilledManifest);
  const result = parseOnce(entry.schema as z.ZodType<unknown>, stored[name]);
  return result.success ? result.data : null;
}

function storedOf(catalog: Catalog, context: ContentContext, name: string): unknown {
  if (name === context.name) return context.parsed;
  return catalog.datasets[name] ? parsedStored(catalog, name, context.stored) : null;
}

function resolves(catalog: Catalog, ref: Reference, context: ContentContext): { ok: boolean; note?: string } {
  const source = catalog.sources[ref.dataset];
  if (source) return { ok: source.has(ref.id) };
  const target = catalog.datasets[ref.dataset];
  if (!target?.idsOf) return { ok: false, note: " (not a dataset others may reference)" };
  const data = storedOf(catalog, context, ref.dataset);
  if (data === null) return { ok: false, note: " (no stored dataset)" };
  return { ok: target.idsOf(data as never).includes(ref.id) };
}

function recheckersOf(catalog: Catalog, name: string): string[] {
  return Object.entries(catalog.datasets)
    .filter(([other, entry]) => other !== name && (entry.recheckTriggers ?? []).includes(name))
    .map(([other]) => other);
}

function withRecheckers(catalog: Catalog, names: readonly string[]): string[] {
  return [...new Set([...names, ...names.flatMap((name) => recheckersOf(catalog, name))])];
}

function ownIssues(entry: DatasetEntry, context: ContentContext, read: (dataset: string) => unknown): DatasetIssue[] {
  const checkContext = { storedOf: read, collectionOf: (key: string) => collectionOf(entry, context, key) } as CheckContext;
  return (entry.issuesOf?.(context.parsed as never, checkContext) ?? []).map((issue) => ({ dataset: context.name, ...issue }));
}

function recheckIssues(catalog: Catalog, { name, parsed, stored, collections }: ContentContext): DatasetIssue[] {
  return recheckersOf(catalog, name).flatMap((other) => {
    const data = parsedStored(catalog, other, stored);
    if (data === null) return [];
    const context = { name: other, parsed: data, stored, collections };
    const read = (dataset: string): unknown => (dataset === name ? parsed : storedOf(catalog, context, dataset));
    return ownIssues(entryOf(catalog, other), context, read).filter((issue) => !issue.warning);
  });
}

function outgoingIssues(catalog: Catalog, context: ContentContext): DatasetIssue[] {
  const refs = entryOf(catalog, context.name).referencesOf(context.parsed as never);
  return refs.flatMap((ref) => {
    const { ok, note = "" } = resolves(catalog, ref, context);
    return ok ? [] : [{ dataset: context.name, path: ref.path, message: `"${ref.id}" is not in ${ref.dataset}${note}` }];
  });
}

function incomingIssues(catalog: Catalog, { name, parsed, stored }: ContentContext): DatasetIssue[] {
  const entry = entryOf(catalog, name);
  if (!entry.idsOf) return [];
  const ids = new Set(entry.idsOf(parsed as never));
  return Object.entries(catalog.datasets)
    .filter(([other]) => other !== name)
    .flatMap(([other, referrer]) => {
      const data = parsedStored(catalog, other, stored);
      if (data === null) return [];
      return referrer
        .referencesOf(data as never)
        .filter((ref) => ref.dataset === name && !ids.has(ref.id))
        .map((ref) => ({ dataset: other, path: ref.path, message: `"${ref.id}" is no longer in ${name}` }));
    });
}

export function checkContent(catalog: Catalog, name: string, data: unknown, stored: StoredData, collections: CollectionData = {}): Checked {
  const { schema } = entryOf(catalog, name);
  if (schema === undefined) throw new Error(`${name} is stored in parts: check it with checkParts`);
  const result = parseOnce(schema as z.ZodType<unknown>, data);
  if (!result.success) return { issues: zodIssues(name, result.error), warnings: [] };
  return contentIssues(catalog, { name, parsed: result.data, stored, collections });
}

export function checkData(catalog: Catalog, name: string, data: unknown, stored: StoredData, collections: CollectionData = {}): DatasetIssue[] {
  return checkContent(catalog, name, data, stored, collections).issues;
}

function collectionOf(entry: DatasetEntry, { name, collections = {} }: ContentContext, key: string): unknown {
  if (!((entry.collections ?? []) as readonly string[]).includes(key)) throw new Error(`${name} reads the collection "${key}", which its catalog entry does not declare`);
  return collections[key] ?? null;
}

function contentIssues(catalog: Catalog, context: ContentContext): Checked {
  const own = ownIssues(entryOf(catalog, context.name), context, (other) => storedOf(catalog, context, other));
  const found = [...own, ...outgoingIssues(catalog, context), ...incomingIssues(catalog, context), ...recheckIssues(catalog, context)];
  return { issues: onePerPath(found.filter((issue) => !issue.warning)), warnings: found.filter((issue) => issue.warning) };
}

function duplicateKeyIssues(name: string, parsed: ReadonlyArray<{ key: string; file: string }>): DatasetIssue[] {
  const filesByKey = new Map<string, string[]>();
  parsed.forEach(({ key, file }) => filesByKey.set(key, [...(filesByKey.get(key) ?? []), file]));
  return [...filesByKey]
    .filter(([, files]) => files.length > 1)
    .map(([key, files]) => ({ dataset: name, path: [key], message: `key "${key}" is in more than one part: ${files.join(", ")}` }));
}

function partSchemaIssues(name: string, results: ReadonlyArray<{ file: string; result: z.ZodSafeParseResult<unknown> }>): DatasetIssue[] {
  return results.flatMap(({ file, result }) =>
    result.success ? [] : result.error.issues.map((issue) => ({ dataset: name, path: [file, ...issue.path] as IssuePath, message: issue.message })),
  );
}

export function checkParts(catalog: Catalog, name: string, files: readonly PartFile[], stored: StoredData, collections: CollectionData = {}): Checked & { parts: Part[] } {
  const { parts: spec } = entryOf(catalog, name);
  if (spec === undefined) throw new Error(`${name} is one document: check it with checkContent`);
  const results = files.map(({ file, data }) => ({ file, result: parseOnce(spec.schema as z.ZodType<unknown>, data) }));
  const schemaIssues = partSchemaIssues(name, results);
  if (schemaIssues.length > 0) return { issues: schemaIssues, warnings: [], parts: [] };
  const parsed = results.map(({ file, result }) => ({ file, key: spec.keyOf(result.data), data: result.data as unknown }));
  const duplicates = duplicateKeyIssues(name, parsed);
  if (duplicates.length > 0) return { issues: duplicates, warnings: [], parts: [] };
  parsed.sort(byKey);
  const { issues, warnings } = contentIssues(catalog, { name, parsed: parsed.map((part) => part.data), stored, collections });
  return { issues, warnings, parts: issues.length > 0 ? [] : parsed.map(({ key, data }) => ({ key, data, summary: spec.summaryOf(data) })) };
}

async function withPartData(db: Db, manifest: Manifest): Promise<FilledManifest> {
  const { parts } = await readParts(db, manifest);
  const dataById = new Map(parts.map((part) => [part.partId, part.data]));
  return { ...manifest, parts: manifest.parts.map((entry) => (dataById.has(entry.partId) ? { ...entry, data: dataById.get(entry.partId) } : entry)) };
}

export function withPartReads(catalog: Catalog, names: readonly string[]): Set<string> {
  const recheckers = withRecheckers(catalog, names).filter((name) => !names.includes(name));
  const read = [...recheckers, ...[...names, ...recheckers].flatMap((name) => entryOf(catalog, name).reads ?? [])];
  return new Set(read.filter((name) => entryOf(catalog, name).parts !== undefined));
}

export async function readStored(db: Db, catalog: Catalog, names: readonly string[] = []): Promise<{ stored: StoredData; revisions: Record<string, number> }> {
  const docs = await db
    .collection<{ _id: string; revision: number; data: unknown }>(DATASETS)
    .find({ _id: { $in: Object.keys(catalog.datasets) } }, { projection: { revision: 1, data: 1 } })
    .toArray();
  const stored: StoredData = Object.fromEntries(docs.map((doc) => [doc._id, doc.data]));
  for (const name of withPartReads(catalog, names)) if (stored[name] !== undefined) stored[name] = await withPartData(db, stored[name] as Manifest);
  return { stored, revisions: Object.fromEntries(docs.map((doc) => [doc._id, doc.revision])) };
}

export async function readCollections(catalog: Catalog, names: readonly string[], readCollection: ReadCollection): Promise<CollectionData> {
  const keys = [...new Set(withRecheckers(catalog, names).flatMap((name) => entryOf(catalog, name).collections ?? []))];
  const collections: CollectionData = {};
  for (const key of keys) {
    const spec = catalog.collections?.[key];
    if (!spec) throw new Error(`the catalog declares no collection "${key}"`);
    collections[key] = await readCollection(key, spec);
  }
  return collections;
}

async function storedPartIssues(db: Db, catalog: Catalog, name: string, { stored, collections }: Pick<ContentContext, "stored" | "collections">): Promise<Checked> {
  const manifest = stored[name] as FilledManifest;
  const isFilled = manifest.parts.every((entry) => entry.data !== undefined);
  const found: { parts: FilledManifest["parts"]; missing: string[] } = isFilled ? { parts: manifest.parts, missing: [] } : await readParts(db, manifest);
  const files = found.parts.map(({ key, data }) => ({ file: key, data }));
  if (found.missing.length === 0) return checkParts(catalog, name, files, stored, collections);
  const keyById = new Map(manifest.parts.map((entry) => [entry.partId, entry.key]));
  const missing = found.missing.map((partId) => ({ dataset: name, path: [keyById.get(partId) ?? partId], message: `part ${partId} is not stored` }));
  const { parts: spec } = entryOf(catalog, name);
  const results = spec === undefined ? [] : files.map(({ file, data }) => ({ file, result: spec.schema.safeParse(data) }));
  return { issues: [...missing, ...partSchemaIssues(name, results)], warnings: [] };
}

export interface StoredCheck {
  checked: Array<{ dataset: string; revision: number | undefined }>;
  missing: string[];
  issues: DatasetIssue[];
  warnings?: DatasetIssue[];
}

export async function checkStored(db: Db, catalog: Catalog, names: readonly string[], readCollection?: ReadCollection): Promise<StoredCheck> {
  names.forEach((name) => entryOf(catalog, name));
  const { stored, revisions } = await readStored(db, catalog, names);
  const present = names.filter((name) => stored[name] !== undefined);
  const collections = readCollection ? await readCollections(catalog, present, readCollection) : {};
  const [issues, warnings]: [DatasetIssue[], DatasetIssue[]] = [[], []];
  for (const name of present) {
    const found = entryOf(catalog, name).parts
      ? await storedPartIssues(db, catalog, name, { stored, collections })
      : checkContent(catalog, name, stored[name], stored, collections);
    issues.push(...found.issues);
    warnings.push(...found.warnings);
  }
  return {
    checked: present.map((dataset) => ({ dataset, revision: revisions[dataset] })),
    missing: names.filter((name) => stored[name] === undefined),
    issues: onePerPath(issues),
    ...(warnings.length > 0 && { warnings }),
  };
}
