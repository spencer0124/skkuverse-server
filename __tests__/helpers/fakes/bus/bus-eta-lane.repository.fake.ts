import { BusEtaLaneReadError } from "../../../../src/bus/eta/lane/bus-eta-lane.error";
import type { StoredLaneCorridor } from "../../../../src/bus/eta/lane/bus-eta-lane.document";
import type { BusEtaLaneRepository } from "../../../../src/bus/eta/lane/bus-eta-lane.repository";
import { storedLaneCorridor } from "../../../../src/bus/eta/lane/bus-eta-lane.schema";
import type { PublicOf } from "../public-of";

export class FakeBusEtaLaneRepository implements PublicOf<BusEtaLaneRepository> {
  stored: { revision: unknown; data: unknown } | null = null;
  failWith: Error | null = null;
  readCount = 0;

  storeCorridor(data: unknown): number {
    const revision = typeof this.stored?.revision === "number" ? this.stored.revision + 1 : 1;
    this.stored = { revision, data: structuredClone(data) };
    return revision;
  }

  async findCorridor(): Promise<StoredLaneCorridor | null> {
    if (this.failWith) throw new BusEtaLaneReadError(this.failWith);
    this.readCount += 1;
    if (this.stored === null) return null;
    const parsed = storedLaneCorridor.safeParse(structuredClone(this.stored));
    return parsed.success ? parsed.data : null;
  }
}
