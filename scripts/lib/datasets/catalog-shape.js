const { z } = require("zod");

const fn = z.custom((value) => typeof value === "function", "must be a function");
const zodSchema = z.custom((value) => typeof value?.safeParse === "function", "must be a zod schema");
const names = z.array(z.string());

const source = z.strictObject({ owner: z.string(), has: fn, ids: fn });

const collection = z
  .strictObject({
    database: z.string(),
    name: z.string(),
    projection: z.record(z.string(), z.unknown()),
    keyOf: fn,
    fromFile: fn.optional(),
    splitExpired: fn.optional(),
    applyCommand: fn.optional(),
  })
  .refine((spec) => spec.fromFile === undefined || spec.applyCommand !== undefined, "fromFile needs applyCommand");

const parts = z.strictObject({ schema: zodSchema, keyOf: fn, summaryOf: fn, changesOf: fn.optional() });

const dataset = z
  .strictObject({
    owner: z.string(),
    schema: zodSchema.optional(),
    parts: parts.optional(),
    issuesOf: fn.optional(),
    referencesOf: fn,
    idsOf: fn.optional(),
    reads: names.optional(),
    collections: names.optional(),
    recheckTriggers: names.optional(),
  })
  .refine((entry) => (entry.schema === undefined) !== (entry.parts === undefined), "exactly one of schema or parts");

const catalogShape = z.strictObject({
  collections: z.record(z.string(), collection),
  sources: z.record(z.string(), source),
  datasets: z.record(z.string(), dataset),
});

function issueLine(issue) {
  const where = issue.path.join(".");
  const message = issue.code === "unrecognized_keys" ? `unrecognized key ${issue.keys.map((key) => JSON.stringify(key)).join(", ")}` : issue.message;
  return `${where}: ${message}`;
}

function unresolvedNames(catalog) {
  return Object.entries(catalog.datasets).flatMap(([name, entry]) => {
    const unresolved = (field, known) => (entry[field] ?? []).filter((each) => !(each in known)).map((each) => `datasets.${name}.${field}: "${each}" is not in ${known === catalog.datasets ? "datasets" : "collections"}`);
    return [...unresolved("collections", catalog.collections), ...unresolved("reads", catalog.datasets), ...unresolved("recheckTriggers", catalog.datasets)];
  });
}

function checkCatalogShape(catalog) {
  const parsed = catalogShape.safeParse(catalog);
  const lines = parsed.success ? unresolvedNames(catalog) : parsed.error.issues.map(issueLine);
  if (lines.length > 0) throw new Error(`the data tool catalog is malformed:\n  ${lines.join("\n  ")}`);
  return catalog;
}

module.exports = { checkCatalogShape };
