import { MINIAPPS_DATASET } from "../../../../src/miniapps/miniapps.constants";
import { MiniappsRegistryReadError } from "../../../../src/miniapps/miniapps.error";
import type { MiniappsRepository } from "../../../../src/miniapps/miniapps.repository";
import { storedRegistry } from "../../../../src/miniapps/miniapps.schema";
import type { MiniAppsRegistryRevision } from "../../../../src/miniapps/miniapps.types";
import type { PublicOf } from "../public-of";

export class FakeMiniappsRepository implements PublicOf<MiniappsRepository> {
  datasets = new Map<string, { revision: unknown; data: unknown }>();
  failWith: Error | null = null;
  readCount = 0;

  static seededWith(data: unknown): FakeMiniappsRepository {
    const repository = new FakeMiniappsRepository();
    repository.storeRegistry(data);
    return repository;
  }

  storeRegistry(data: unknown): number {
    const current = this.datasets.get(MINIAPPS_DATASET);
    const revision = typeof current?.revision === "number" ? current.revision + 1 : 1;
    this.datasets.set(MINIAPPS_DATASET, { revision, data: structuredClone(data) });
    return revision;
  }

  async findRegistry(): Promise<MiniAppsRegistryRevision | null> {
    if (this.failWith) throw new MiniappsRegistryReadError(this.failWith);
    this.readCount += 1;
    const doc = this.datasets.get(MINIAPPS_DATASET);
    if (doc === undefined) return null;
    const parsed = storedRegistry.safeParse(structuredClone({ revision: doc.revision, data: doc.data }));
    return parsed.success ? { revision: parsed.data.revision, registry: parsed.data.data } : null;
  }
}
