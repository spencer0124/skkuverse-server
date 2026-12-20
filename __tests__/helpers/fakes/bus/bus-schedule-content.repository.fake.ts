import { BUS_SERVICE_NOTICES_DATASET } from "../../../../src/bus/schedule-content/bus-schedule-content.constants";
import { BusScheduleContentReadError } from "../../../../src/bus/schedule-content/bus-schedule-content.error";
import type { BusScheduleContentRepository } from "../../../../src/bus/schedule-content/bus-schedule-content.repository";
import { storedServiceNotices } from "../../../../src/bus/schedule-content/bus-schedule-content.schema";
import type { ServiceNoticesRevision } from "../../../../src/bus/schedule-content/bus-schedule-content.types";
import type { PublicOf } from "../public-of";

export class FakeBusScheduleContentRepository implements PublicOf<BusScheduleContentRepository> {
  datasets = new Map<string, { revision: unknown; data: unknown }>();
  failWith: Error | null = null;
  readCount = 0;

  storeServiceNotices(data: unknown): number {
    return this.store(BUS_SERVICE_NOTICES_DATASET, data);
  }

  async findServiceNotices(): Promise<ServiceNoticesRevision | null> {
    const doc = this.read(BUS_SERVICE_NOTICES_DATASET);
    if (doc === undefined) return null;
    const parsed = storedServiceNotices.safeParse(structuredClone(doc));
    return parsed.success ? { revision: parsed.data.revision, services: parsed.data.data.services } : null;
  }

  private store(dataset: string, data: unknown): number {
    const current = this.datasets.get(dataset);
    const revision = typeof current?.revision === "number" ? current.revision + 1 : 1;
    this.datasets.set(dataset, { revision, data: structuredClone(data) });
    return revision;
  }

  private read(dataset: string): { revision: unknown; data: unknown } | undefined {
    if (this.failWith) throw new BusScheduleContentReadError(dataset, this.failWith);
    this.readCount += 1;
    return this.datasets.get(dataset);
  }
}
