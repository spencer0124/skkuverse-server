const { readParts } = require("./parts");

const DATASETS = "datasets";

function zodIssues(dataset, error) {
  return error.issues.map((issue) => ({ dataset, path: issue.path, message: issue.message }));
}

function onePerPath(issues) {
  const seen = new Set();
  return issues.filter((issue) => {
    const key = `${issue.dataset}\u0000${issue.path.join("\u0000")}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function entryOf(catalog, name) {
  const entry = catalog.datasets[name];
  if (!entry) throw new Error(`unknown dataset "${name}" (known: ${Object.keys(catalog.datasets).join(", ")})`);
  return entry;
}

function parsedParts({ schema }, manifest) {
  if (!Array.isArray(manifest.parts) || manifest.parts.some((entry) => entry.data === undefined)) return null;
  const entries = [...manifest.parts].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  const results = entries.map((entry) => schema.safeParse(entry.data));
  return results.every((result) => result.success) ? results.map((result) => result.data) : null;
}

function parsedStored(catalog, name, stored) {
  if (stored[name] === undefined) return null;
  const entry = entryOf(catalog, name);
  if (entry.parts) return parsedParts(entry.parts, stored[name]);
  const result = entry.schema.safeParse(stored[name]);
  return result.success ? result.data : null;
}

function storedOf(catalog, context, name) {
  if (name === context.name) return context.parsed;
  return catalog.datasets[name] ? parsedStored(catalog, name, context.stored) : null;
}

function resolves(catalog, ref, context) {
  const source = catalog.sources[ref.dataset];
  if (source) return { ok: source.has(ref.id) };
  const target = catalog.datasets[ref.dataset];
  if (!target || !target.idsOf) return { ok: false, note: " (not a dataset others may reference)" };
  const data = storedOf(catalog, context, ref.dataset);
  if (data === null) return { ok: false, note: " (no stored dataset)" };
  return { ok: target.idsOf(data).includes(ref.id) };
}

function recheckersOf(catalog, name) {
  return Object.keys(catalog.datasets).filter((other) => other !== name && (catalog.datasets[other].recheckTriggers ?? []).includes(name));
}

function withRecheckers(catalog, names) {
  return [...new Set([...names, ...names.flatMap((name) => recheckersOf(catalog, name))])];
}

function recheckIssues(catalog, { name, parsed, stored, collections }) {
  return recheckersOf(catalog, name).flatMap((other) => {
    const entry = catalog.datasets[other];
    const data = parsedStored(catalog, other, stored);
    if (data === null || !entry.issuesOf) return [];
    const context = { name: other, parsed: data, stored, collections };
    const storedOfOther = (dataset) => (dataset === name ? parsed : storedOf(catalog, context, dataset));
    return entry
      .issuesOf(data, { storedOf: storedOfOther, collectionOf: (key) => collectionOf(entry, context, key) })
      .filter((issue) => !issue.warning)
      .map((issue) => ({ dataset: other, ...issue }));
  });
}

function outgoingIssues(catalog, context) {
  const refs = entryOf(catalog, context.name).referencesOf(context.parsed);
  return refs.flatMap((ref) => {
    const { ok, note = "" } = resolves(catalog, ref, context);
    return ok ? [] : [{ dataset: context.name, path: ref.path, message: `"${ref.id}" is not in ${ref.dataset}${note}` }];
  });
}

function incomingIssues(catalog, { name, parsed, stored }) {
  const entry = entryOf(catalog, name);
  if (!entry.idsOf) return [];
  const ids = new Set(entry.idsOf(parsed));
  return Object.keys(catalog.datasets)
    .filter((other) => other !== name)
    .flatMap((other) => {
      const data = parsedStored(catalog, other, stored);
      if (data === null) return [];
      return catalog.datasets[other]
        .referencesOf(data)
        .filter((ref) => ref.dataset === name && !ids.has(ref.id))
        .map((ref) => ({ dataset: other, path: ref.path, message: `"${ref.id}" is no longer in ${name}` }));
    });
}

function checkContent(catalog, name, data, stored, collections = {}) {
  const entry = entryOf(catalog, name);
  const result = entry.schema.safeParse(data);
  if (!result.success) return { issues: zodIssues(name, result.error), warnings: [] };
  return contentIssues(catalog, entry, { name, parsed: result.data, stored, collections });
}

function checkData(catalog, name, data, stored, collections = {}) {
  return checkContent(catalog, name, data, stored, collections).issues;
}

function collectionOf(entry, { name, collections = {} }, key) {
  if (!(entry.collections ?? []).includes(key)) throw new Error(`${name} reads the collection "${key}", which its catalog entry does not declare`);
  return collections[key] ?? null;
}

function contentIssues(catalog, entry, context) {
  const storedOfContext = (other) => storedOf(catalog, context, other);
  const collectionOfContext = (key) => collectionOf(entry, context, key);
  const own = entry.issuesOf
    ? entry.issuesOf(context.parsed, { storedOf: storedOfContext, collectionOf: collectionOfContext }).map((issue) => ({ dataset: context.name, ...issue }))
    : [];
  const found = [...own, ...outgoingIssues(catalog, context), ...incomingIssues(catalog, context), ...recheckIssues(catalog, context)];
  return { issues: onePerPath(found.filter((issue) => !issue.warning)), warnings: found.filter((issue) => issue.warning) };
}

function duplicateKeyIssues(name, parsed) {
  const filesByKey = new Map();
  parsed.forEach(({ key, file }) => filesByKey.set(key, [...(filesByKey.get(key) ?? []), file]));
  return [...filesByKey]
    .filter(([, files]) => files.length > 1)
    .map(([key, files]) => ({ dataset: name, path: [key], message: `key "${key}" is in more than one part: ${files.join(", ")}` }));
}

function partSchemaIssues(name, results) {
  return results.flatMap(({ file, result }) =>
    result.success ? [] : result.error.issues.map((issue) => ({ dataset: name, path: [file, ...issue.path], message: issue.message })),
  );
}

function checkParts(catalog, name, files, stored, collections = {}) {
  const entry = entryOf(catalog, name);
  const { schema, keyOf, summaryOf } = entry.parts;
  const results = files.map(({ file, data }) => ({ file, result: schema.safeParse(data) }));
  const schemaIssues = partSchemaIssues(name, results);
  if (schemaIssues.length > 0) return { issues: schemaIssues, warnings: [], parts: [] };
  const parsed = results.map(({ file, result }) => ({ file, key: keyOf(result.data), data: result.data }));
  const duplicates = duplicateKeyIssues(name, parsed);
  if (duplicates.length > 0) return { issues: duplicates, warnings: [], parts: [] };
  parsed.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  const { issues, warnings } = contentIssues(catalog, entry, { name, parsed: parsed.map((part) => part.data), stored, collections });
  return { issues, warnings, parts: issues.length > 0 ? [] : parsed.map(({ key, data }) => ({ key, data, summary: summaryOf(data) })) };
}

async function withPartData(db, manifest) {
  const { parts } = await readParts(db, manifest);
  const dataById = new Map(parts.map((part) => [part.partId, part.data]));
  return { ...manifest, parts: manifest.parts.map((entry) => (dataById.has(entry.partId) ? { ...entry, data: dataById.get(entry.partId) } : entry)) };
}

async function readStored(db, catalog, names = []) {
  const docs = await db
    .collection(DATASETS)
    .find({ _id: { $in: Object.keys(catalog.datasets) } }, { projection: { revision: 1, data: 1 } })
    .toArray();
  const stored = Object.fromEntries(docs.map((doc) => [doc._id, doc.data]));
  const recheckers = withRecheckers(catalog, names).filter((name) => !names.includes(name));
  const read = new Set([...recheckers, ...[...names, ...recheckers].flatMap((name) => entryOf(catalog, name).reads ?? [])]);
  for (const name of read) if (stored[name] !== undefined && entryOf(catalog, name).parts) stored[name] = await withPartData(db, stored[name]);
  return { stored, revisions: Object.fromEntries(docs.map((doc) => [doc._id, doc.revision])) };
}

async function readCollections(catalog, names, readCollection) {
  const keys = [...new Set(withRecheckers(catalog, names).flatMap((name) => entryOf(catalog, name).collections ?? []))];
  const collections = {};
  for (const key of keys) {
    const spec = catalog.collections?.[key];
    if (!spec) throw new Error(`the catalog declares no collection "${key}"`);
    collections[key] = await readCollection(key, spec);
  }
  return collections;
}

async function storedPartIssues(db, catalog, name, stored, collections) {
  const isFilled = stored[name].parts.every((entry) => entry.data !== undefined);
  const found = isFilled ? { parts: stored[name].parts, missing: [] } : await readParts(db, stored[name]);
  const files = found.parts.map(({ key, data }) => ({ file: key, data }));
  if (found.missing.length === 0) return checkParts(catalog, name, files, stored, collections);
  const keyById = new Map(stored[name].parts.map((entry) => [entry.partId, entry.key]));
  const missing = found.missing.map((partId) => ({ dataset: name, path: [keyById.get(partId)], message: `part ${partId} is not stored` }));
  const { schema } = entryOf(catalog, name).parts;
  return { issues: [...missing, ...partSchemaIssues(name, files.map(({ file, data }) => ({ file, result: schema.safeParse(data) })))], warnings: [] };
}

async function checkStored(db, catalog, names, readCollection) {
  names.forEach((name) => entryOf(catalog, name));
  const { stored, revisions } = await readStored(db, catalog, names);
  const present = names.filter((name) => stored[name] !== undefined);
  const collections = readCollection ? await readCollections(catalog, present, readCollection) : {};
  const [issues, warnings] = [[], []];
  for (const name of present) {
    const found = entryOf(catalog, name).parts
      ? await storedPartIssues(db, catalog, name, stored, collections)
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

module.exports = { checkContent, checkData, checkParts, checkStored, readCollections, readStored };
