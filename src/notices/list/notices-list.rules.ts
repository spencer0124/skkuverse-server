import { clusterKeyOf } from "../notices.rules";
import type { ClusterMember } from "./notices-list.document";

export function selectShownRows<T extends ClusterMember>(batch: readonly T[], decidedKeys: ReadonlySet<string>): T[] {
  const seenKeys = new Set(decidedKeys);
  const shownRows: T[] = [];
  for (const row of batch) {
    if (!seenKeys.has(clusterKeyOf(row))) shownRows.push(row);
    seenKeys.add(clusterKeyOf(row));
  }
  return shownRows;
}
