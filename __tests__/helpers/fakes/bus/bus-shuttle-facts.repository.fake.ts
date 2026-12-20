/**
 * In-memory BusShuttleFactsRepository with the real read's filter, sort and parse (pinned in
 * bus-shuttle-facts.repository.spec.ts): every version of a subject, newest first, parsed with the same mirror, a
 * refused one answered by its term and number with no facts, and one whose term or number cannot be read answered with
 * neither. `store` keeps copies of documents as the crawler inserts them, unchecked; `reads` counts the reads;
 * `failWith` makes every read reject, wrapped as the real read wraps a driver error.
 */
import { BusShuttleFactsReadError } from "../../../../src/bus/shuttle-facts/bus-shuttle-facts.error";
import type { BusShuttleFactsRepository } from "../../../../src/bus/shuttle-facts/bus-shuttle-facts.repository";
import { storedTermVersion, storedTermVersionIdentity } from "../../../../src/bus/shuttle-facts/bus-shuttle-facts.schema";
import type { StoredTermVersion } from "../../../../src/bus/shuttle-facts/bus-shuttle-facts.document";
import type { PublicOf } from "../public-of";

type StoredDoc = Record<string, unknown>;

export class FakeBusShuttleFactsRepository implements PublicOf<BusShuttleFactsRepository> {
  versions: StoredDoc[] = [];
  reads = 0;
  failWith: Error | null = null;

  store(...docs: StoredDoc[]): this {
    this.versions.push(...docs.map((doc) => structuredClone(doc)));
    return this;
  }

  async listTermVersions(subject: string): Promise<StoredTermVersion[]> {
    this.reads += 1;
    if (this.failWith) throw new BusShuttleFactsReadError(subject, this.failWith);
    return this.versions
      .filter((stored) => stored.subject === subject)
      .sort((a, b) => (b.version as number) - (a.version as number))
      .map((doc) => {
        const projected = structuredClone({ subject: doc.subject, term: doc.term, version: doc.version, facts: doc.facts });
        const parsed = storedTermVersion.safeParse(projected);
        if (parsed.success) return { term: parsed.data.term, version: parsed.data.version, facts: parsed.data.facts };
        const identity = storedTermVersionIdentity.safeParse(projected);
        return identity.success ? { term: identity.data.term, version: identity.data.version, facts: null } : { term: null, version: null, facts: null };
      });
  }
}
