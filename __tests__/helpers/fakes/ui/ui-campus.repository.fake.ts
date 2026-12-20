import { CAMPUS_BANNERS_DATASET } from "../../../../src/ui/campus/ui-campus.constants";
import { UiCampusBannersReadError } from "../../../../src/ui/campus/ui-campus.error";
import type { UiCampusRepository } from "../../../../src/ui/campus/ui-campus.repository";
import { storedCampusBanners } from "../../../../src/ui/campus/ui-campus.schema";
import type { CampusBannersRevision } from "../../../../src/ui/campus/ui-campus.types";
import type { PublicOf } from "../public-of";

export class FakeUiCampusRepository implements PublicOf<UiCampusRepository> {
  datasets = new Map<string, { revision: unknown; data: unknown }>();
  failWith: Error | null = null;
  readCount = 0;

  storeCampusBanners(data: unknown): number {
    const current = this.datasets.get(CAMPUS_BANNERS_DATASET);
    const revision = typeof current?.revision === "number" ? current.revision + 1 : 1;
    this.datasets.set(CAMPUS_BANNERS_DATASET, { revision, data: structuredClone(data) });
    return revision;
  }

  async findCampusBanners(): Promise<CampusBannersRevision | null> {
    if (this.failWith) throw new UiCampusBannersReadError(this.failWith);
    this.readCount += 1;
    const doc = this.datasets.get(CAMPUS_BANNERS_DATASET);
    if (doc === undefined) return null;
    const parsed = storedCampusBanners.safeParse(structuredClone({ revision: doc.revision, data: doc.data }));
    return parsed.success ? { revision: parsed.data.revision, banners: parsed.data.data } : null;
  }
}
