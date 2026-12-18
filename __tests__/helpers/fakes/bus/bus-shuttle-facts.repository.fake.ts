/**
 * In-memory BusShuttleFactsRepository with the real read's filter, sort and parse (pinned in
 * bus-shuttle-facts.repository.spec.ts): a subject's newest revision below a number (any when null), parsed with the
 * same mirror, and a refused one answered by its number with no facts. `store` keeps copies of documents as the
 * crawler inserts them, unchecked; `reads` counts the reads; `failWith` makes every read reject, wrapped as the real
 * read wraps a driver error.
 */
import type { BusShuttleFactsRepository } from "../../../../src/bus/shuttle-facts/bus-shuttle-facts.repository";
import { BusShuttleFactsReadError } from "../../../../src/bus/shuttle-facts/bus-shuttle-facts.error";
import { storedShuttleRevision } from "../../../../src/bus/shuttle-facts/bus-shuttle-facts.schema";
import type { StoredRevision } from "../../../../src/bus/shuttle-facts/bus-shuttle-facts.types";
import type { PublicOf } from "../public-of";

type StoredDoc = Record<string, unknown>;

export class FakeBusShuttleFactsRepository implements PublicOf<BusShuttleFactsRepository> {
  revisions: StoredDoc[] = [];
  reads = 0;
  failWith: Error | null = null;

  store(...docs: StoredDoc[]): this {
    this.revisions.push(...docs.map((doc) => structuredClone(doc)));
    return this;
  }

  async findNewestRevision(subject: string, below: number | null): Promise<StoredRevision | null> {
    this.reads += 1;
    if (this.failWith) throw new BusShuttleFactsReadError(subject, this.failWith);
    const [doc] = this.revisions
      .filter((stored) => stored.subject === subject && (below === null || (stored.revision as number) < below))
      .sort((a, b) => (b.revision as number) - (a.revision as number));
    if (!doc) return null;
    const parsed = storedShuttleRevision.safeParse(structuredClone({ subject: doc.subject, revision: doc.revision, facts: doc.facts }));
    if (parsed.success) return { revision: parsed.data.revision, facts: parsed.data.facts };
    return { revision: Number.isInteger(doc.revision) ? (doc.revision as number) : null, facts: null };
  }
}
