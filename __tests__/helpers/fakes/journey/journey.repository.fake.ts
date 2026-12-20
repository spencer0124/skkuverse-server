import type { StoredJourneyRoutes } from "../../../../src/journey/journey.document";
import { JourneyRoutesReadError } from "../../../../src/journey/journey.error";
import type { JourneyRepository } from "../../../../src/journey/journey.repository";
import { storedJourneyRoutes } from "../../../../src/journey/journey.schema";
import type { PublicOf } from "../public-of";

export class FakeJourneyRepository implements PublicOf<JourneyRepository> {
  stored: { revision: unknown; data: unknown } | null = null;
  failWith: Error | null = null;
  readCount = 0;

  storeRoutes(data: unknown): number {
    const revision = typeof this.stored?.revision === "number" ? this.stored.revision + 1 : 1;
    this.stored = { revision, data: structuredClone(data) };
    return revision;
  }

  async findRoutes(): Promise<StoredJourneyRoutes | null> {
    if (this.failWith) throw new JourneyRoutesReadError(this.failWith);
    this.readCount += 1;
    if (this.stored === null) return null;
    const parsed = storedJourneyRoutes.safeParse(structuredClone(this.stored));
    return parsed.success ? parsed.data : null;
  }
}
