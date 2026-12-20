import { MAP_LAYER_SETS_DATASET } from "../../../../src/map/layer-set/map-layer-set.constants";
import { MapLayerSetsReadError } from "../../../../src/map/layer-set/map-layer-set.error";
import type { MapLayerSetRepository } from "../../../../src/map/layer-set/map-layer-set.repository";
import { storedLayerSets } from "../../../../src/map/layer-set/map-layer-set.schema";
import type { MapLayerSetsRevision } from "../../../../src/map/layer-set/map-layer-set.types";
import type { PublicOf } from "../public-of";

export class FakeMapLayerSetRepository implements PublicOf<MapLayerSetRepository> {
  datasets = new Map<string, { revision: unknown; data: unknown }>();
  failWith: Error | null = null;
  readCount = 0;

  storeLayerSets(data: unknown): number {
    const current = this.datasets.get(MAP_LAYER_SETS_DATASET);
    const revision = typeof current?.revision === "number" ? current.revision + 1 : 1;
    this.datasets.set(MAP_LAYER_SETS_DATASET, { revision, data: structuredClone(data) });
    return revision;
  }

  async findLayerSets(): Promise<MapLayerSetsRevision | null> {
    if (this.failWith) throw new MapLayerSetsReadError(this.failWith);
    this.readCount += 1;
    const doc = this.datasets.get(MAP_LAYER_SETS_DATASET);
    if (doc === undefined) return null;
    const parsed = storedLayerSets.safeParse(structuredClone({ revision: doc.revision, data: doc.data }));
    return parsed.success ? { revision: parsed.data.revision, ...parsed.data.data } : null;
  }
}
