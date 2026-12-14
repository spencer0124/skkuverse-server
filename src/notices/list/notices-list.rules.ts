import { clusterKeyOf } from "../notices.rules";
import type { ClusterMember } from "./notices-list.document";

// WHY: the shown copy is the first in list order, whose (date, _id) a crawl never moves; `crawledAt` moves on a views
// refresh with no edit, so picking by it lost or repeated rows mid-scroll. The batch is in list order.
export function selectShownRows<T extends ClusterMember>(batch: readonly T[], decidedKeys: ReadonlySet<string>): T[] {
  const seenKeys = new Set(decidedKeys);
  const shownRows: T[] = [];
  for (const row of batch) {
    if (!seenKeys.has(clusterKeyOf(row))) shownRows.push(row);
    seenKeys.add(clusterKeyOf(row));
  }
  return shownRows;
}
