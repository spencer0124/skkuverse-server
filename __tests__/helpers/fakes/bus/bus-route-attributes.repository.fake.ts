import { BusRouteAttributesReadError } from "../../../../src/bus/route-attributes/bus-route-attributes.error";
import type { StoredRouteAttributes } from "../../../../src/bus/route-attributes/bus-route-attributes.document";
import type { BusRouteAttributesRepository } from "../../../../src/bus/route-attributes/bus-route-attributes.repository";
import { storedRouteAttributes } from "../../../../src/bus/route-attributes/bus-route-attributes.schema";
import type { PublicOf } from "../public-of";

export class FakeBusRouteAttributesRepository implements PublicOf<BusRouteAttributesRepository> {
  stored: { revision: unknown; data: unknown } | null = null;
  failWith: Error | null = null;
  readCount = 0;

  storeAttributes(data: unknown): number {
    const revision = typeof this.stored?.revision === "number" ? this.stored.revision + 1 : 1;
    this.stored = { revision, data: structuredClone(data) };
    return revision;
  }

  async findAttributes(): Promise<StoredRouteAttributes | null> {
    if (this.failWith) throw new BusRouteAttributesReadError(this.failWith);
    this.readCount += 1;
    if (this.stored === null) return null;
    const parsed = storedRouteAttributes.safeParse(structuredClone(this.stored));
    return parsed.success ? parsed.data : null;
  }
}
