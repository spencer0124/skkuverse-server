import type { StoredBusStops } from "../../../../src/bus/stops/bus-stops.document";
import { BusStopsReadError } from "../../../../src/bus/stops/bus-stops.error";
import type { BusStopsRepository } from "../../../../src/bus/stops/bus-stops.repository";
import { storedBusStops } from "../../../../src/bus/stops/bus-stops.schema";
import type { PublicOf } from "../public-of";

export class FakeBusStopsRepository implements PublicOf<BusStopsRepository> {
  stored: { revision: unknown; data: unknown } | null = null;
  failWith: Error | null = null;
  readCount = 0;

  storeStops(data: unknown): number {
    const revision = typeof this.stored?.revision === "number" ? this.stored.revision + 1 : 1;
    this.stored = { revision, data: structuredClone(data) };
    return revision;
  }

  async findStops(): Promise<StoredBusStops | null> {
    if (this.failWith) throw new BusStopsReadError(this.failWith);
    this.readCount += 1;
    if (this.stored === null) return null;
    const parsed = storedBusStops.safeParse(structuredClone(this.stored));
    return parsed.success ? parsed.data : null;
  }
}
