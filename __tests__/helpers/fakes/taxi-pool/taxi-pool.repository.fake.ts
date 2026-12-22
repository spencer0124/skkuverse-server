import type { StoredPlaces } from "../../../../src/taxi-pool/taxi-pool.document";
import { TaxiPoolPlacesReadError } from "../../../../src/taxi-pool/taxi-pool.error";
import type { TaxiPoolRepository } from "../../../../src/taxi-pool/taxi-pool.repository";
import { storedPlaces } from "../../../../src/taxi-pool/taxi-pool.schema";
import type { PublicOf } from "../public-of";

export class FakeTaxiPoolRepository implements PublicOf<TaxiPoolRepository> {
  stored: { revision: unknown; data: unknown } | null = null;
  failWith: Error | null = null;
  readCount = 0;

  static seededWith(data: unknown): FakeTaxiPoolRepository {
    const repository = new FakeTaxiPoolRepository();
    repository.storePlaces(data);
    return repository;
  }

  storePlaces(data: unknown): number {
    const revision = typeof this.stored?.revision === "number" ? this.stored.revision + 1 : 1;
    this.stored = { revision, data: structuredClone(data) };
    return revision;
  }

  async findPlaces(): Promise<StoredPlaces | null> {
    if (this.failWith) throw new TaxiPoolPlacesReadError(this.failWith);
    this.readCount += 1;
    if (this.stored === null) return null;
    const parsed = storedPlaces.safeParse(structuredClone(this.stored));
    return parsed.success ? parsed.data : null;
  }
}
