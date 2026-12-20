import { SubwayTopologyReadError } from "../../../../src/subway/topology/subway-topology.error";
import type { StoredSubwayTopology } from "../../../../src/subway/topology/subway-topology.document";
import type { SubwayTopologyRepository } from "../../../../src/subway/topology/subway-topology.repository";
import { storedSubwayTopology } from "../../../../src/subway/topology/subway-topology.schema";
import type { PublicOf } from "../public-of";

export class FakeSubwayTopologyRepository implements PublicOf<SubwayTopologyRepository> {
  stored: { revision: unknown; data: unknown } | null = null;
  failWith: Error | null = null;
  readCount = 0;

  storeTopology(data: unknown): number {
    const revision = typeof this.stored?.revision === "number" ? this.stored.revision + 1 : 1;
    this.stored = { revision, data: structuredClone(data) };
    return revision;
  }

  async findTopology(): Promise<StoredSubwayTopology | null> {
    if (this.failWith) throw new SubwayTopologyReadError(this.failWith);
    this.readCount += 1;
    if (this.stored === null) return null;
    const parsed = storedSubwayTopology.safeParse(structuredClone(this.stored));
    return parsed.success ? parsed.data : null;
  }
}
