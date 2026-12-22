import type { StoredDepartureSpots } from "../../../../src/taxi-pool/taxi-pool.document";
import { TaxiPoolDepartureSpotsReadError } from "../../../../src/taxi-pool/taxi-pool.error";
import type { TaxiPoolRepository } from "../../../../src/taxi-pool/taxi-pool.repository";
import { storedDepartureSpots } from "../../../../src/taxi-pool/taxi-pool.schema";
import type { PublicOf } from "../public-of";

export class FakeTaxiPoolRepository implements PublicOf<TaxiPoolRepository> {
  stored: { revision: unknown; data: unknown } | null = null;
  failWith: Error | null = null;
  readCount = 0;

  static seededWith(data: unknown): FakeTaxiPoolRepository {
    const repository = new FakeTaxiPoolRepository();
    repository.storeDepartureSpots(data);
    return repository;
  }

  storeDepartureSpots(data: unknown): number {
    const revision = typeof this.stored?.revision === "number" ? this.stored.revision + 1 : 1;
    this.stored = { revision, data: structuredClone(data) };
    return revision;
  }

  async findDepartureSpots(): Promise<StoredDepartureSpots | null> {
    if (this.failWith) throw new TaxiPoolDepartureSpotsReadError(this.failWith);
    this.readCount += 1;
    if (this.stored === null) return null;
    const parsed = storedDepartureSpots.safeParse(structuredClone(this.stored));
    return parsed.success ? parsed.data : null;
  }
}
