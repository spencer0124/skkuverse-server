import { TRANSIT_LAYOUT_DATASET } from "../../../../src/ui/transit/ui-transit.constants";
import { UiTransitLayoutReadError } from "../../../../src/ui/transit/ui-transit.error";
import type { UiTransitRepository } from "../../../../src/ui/transit/ui-transit.repository";
import { storedTransitLayout } from "../../../../src/ui/transit/ui-transit.schema";
import type { TransitLayoutRevision } from "../../../../src/ui/transit/ui-transit.types";
import type { PublicOf } from "../public-of";

export class FakeUiTransitRepository implements PublicOf<UiTransitRepository> {
  datasets = new Map<string, { revision: unknown; data: unknown }>();
  failWith: Error | null = null;
  readCount = 0;

  storeTransitLayout(data: unknown): number {
    const current = this.datasets.get(TRANSIT_LAYOUT_DATASET);
    const revision = typeof current?.revision === "number" ? current.revision + 1 : 1;
    this.datasets.set(TRANSIT_LAYOUT_DATASET, { revision, data: structuredClone(data) });
    return revision;
  }

  async findTransitLayout(): Promise<TransitLayoutRevision | null> {
    if (this.failWith) throw new UiTransitLayoutReadError(this.failWith);
    this.readCount += 1;
    const doc = this.datasets.get(TRANSIT_LAYOUT_DATASET);
    if (doc === undefined) return null;
    const parsed = storedTransitLayout.safeParse(structuredClone({ revision: doc.revision, data: doc.data }));
    return parsed.success ? { revision: parsed.data.revision, layout: parsed.data.data } : null;
  }
}
