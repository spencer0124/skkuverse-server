import { HOME_LAYOUT_DATASET } from "../../../../src/ui/home/ui-home.constants";
import { UiHomeLayoutReadError } from "../../../../src/ui/home/ui-home.error";
import type { UiHomeRepository } from "../../../../src/ui/home/ui-home.repository";
import { storedHomeLayout } from "../../../../src/ui/home/ui-home.schema";
import type { HomeLayoutRevision } from "../../../../src/ui/home/ui-home.types";
import type { PublicOf } from "../public-of";

export class FakeUiHomeRepository implements PublicOf<UiHomeRepository> {
  datasets = new Map<string, { revision: unknown; data: unknown }>();
  failWith: Error | null = null;
  readCount = 0;

  storeHomeLayout(data: unknown): number {
    const current = this.datasets.get(HOME_LAYOUT_DATASET);
    const revision = typeof current?.revision === "number" ? current.revision + 1 : 1;
    this.datasets.set(HOME_LAYOUT_DATASET, { revision, data: structuredClone(data) });
    return revision;
  }

  async findHomeLayout(): Promise<HomeLayoutRevision | null> {
    if (this.failWith) throw new UiHomeLayoutReadError(this.failWith);
    this.readCount += 1;
    const doc = this.datasets.get(HOME_LAYOUT_DATASET);
    if (doc === undefined) return null;
    const parsed = storedHomeLayout.safeParse(structuredClone({ revision: doc.revision, data: doc.data }));
    return parsed.success ? { revision: parsed.data.revision, layout: parsed.data.data } : null;
  }
}
