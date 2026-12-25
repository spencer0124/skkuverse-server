import type { Catalog, CheckContext, DatasetEntry } from "./catalog-types";

interface Changed {
  datasets: readonly string[];
  collections: readonly string[];
}

/** The other datasets whose rules read what changes, so that the change may break them. */
export function readersOf(catalog: Catalog, changed: Changed): string[] {
  const reads = ({ reads: datasets = [], collections = [] }: DatasetEntry): boolean => datasets.some((name) => changed.datasets.includes(name)) || collections.some((key) => changed.collections.includes(key));
  return Object.entries(catalog.datasets).flatMap(([name, entry]) => (!changed.datasets.includes(name) && reads(entry) ? [name] : []));
}

function withDeclaredReads(entry: DatasetEntry): DatasetEntry {
  const { issuesOf, reads = [], owner } = entry;
  const declaredOnly = (context: CheckContext): CheckContext => ({
    ...context,
    storedOf: (dataset) => {
      if (!reads.includes(dataset)) throw new Error(`the rules of ${owner} read the dataset "${dataset}", which their catalog entry does not declare`);
      return context.storedOf(dataset);
    },
  });
  return { ...entry, recheckTriggers: [], ...(issuesOf !== undefined && { issuesOf: (data: never, context: CheckContext) => issuesOf(data, declaredOnly(context)) }) };
}

/** The catalog for who runs the rules of `readersOf` again: a read that is not declared would be missing there, so it fails. */
export const withReadersChecked = (catalog: Catalog): Catalog => ({ ...catalog, datasets: Object.fromEntries(Object.entries(catalog.datasets).map(([name, entry]) => [name, withDeclaredReads(entry)])) });
