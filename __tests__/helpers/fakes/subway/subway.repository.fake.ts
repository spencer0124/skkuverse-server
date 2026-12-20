import type { SubwayArrivalsDoc } from "../../../../src/subway/subway.document";
import type { SubwayRepository } from "../../../../src/subway/subway.repository";
import type { PublicOf } from "../public-of";

const copyOf = (doc: SubwayArrivalsDoc): SubwayArrivalsDoc => ({
  ...doc,
  directions: { up: doc.directions.up.map((t) => ({ ...t })), down: doc.directions.down.map((t) => ({ ...t })) },
});

export class FakeSubwayRepository implements PublicOf<SubwayRepository> {
  docs = new Map<string, SubwayArrivalsDoc>();
  replaces = 0;
  failWith: Error | null = null;
  writeFailWith: Error | null = null;

  async upsertArrivals(docs: readonly SubwayArrivalsDoc[]): Promise<void> {
    if (docs.length === 0) return;
    if (this.writeFailWith) throw this.writeFailWith;
    this.replaces += 1;
    for (const doc of docs) this.docs.set(doc._id, copyOf(doc));
  }

  async listArrivals(): Promise<readonly SubwayArrivalsDoc[]> {
    if (this.failWith) throw this.failWith;
    return [...this.docs.values()].map(copyOf);
  }
}
