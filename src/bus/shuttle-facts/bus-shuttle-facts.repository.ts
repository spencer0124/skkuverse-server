import { Injectable } from "@nestjs/common";
import * as Sentry from "@sentry/nestjs";
import type { Collection } from "mongodb";
import type { z } from "zod";
import config from "../../infra/config";
import { HOT_READ_MAX_TIME_MS } from "../../infra/db";
import logger from "../../infra/logger";
import { mongoCollection } from "../../infra/mongo";
import { createLogThrottle } from "../../shared/log-throttle.util";
import { REFUSED_VERSION_ISSUE_INTERVAL_MS } from "./bus-shuttle-facts.constants";
import type { StoredTermVersion, TermVersionDoc } from "./bus-shuttle-facts.document";
import { BusShuttleFactsReadError, BusShuttleFactsTermVersionRefusedError } from "./bus-shuttle-facts.error";
import { storedTermVersion, storedTermVersionIdentity } from "./bus-shuttle-facts.schema";

@Injectable()
export class BusShuttleFactsRepository {
  private readonly refusedThrottle = createLogThrottle(REFUSED_VERSION_ISSUE_INTERVAL_MS);

  // WHY: every version of the subject, newest first, in one read: a subject has tens of terms and a school edit appends
  // a version, so the service picks each term's newest readable one; the crawler, their only writer, keeps no index.
  async listTermVersions(subject: string): Promise<StoredTermVersion[]> {
    const docs = await this.versions()
      .find({ subject }, { projection: { _id: 0, subject: 1, term: 1, version: 1, facts: 1 }, sort: { version: -1 }, maxTimeMS: HOT_READ_MAX_TIME_MS })
      .toArray()
      .catch((err: unknown) => {
        throw new BusShuttleFactsReadError(subject, err);
      });
    return docs.map((doc) => this.toStoredVersion(subject, doc));
  }

  private toStoredVersion(subject: string, doc: TermVersionDoc): StoredTermVersion {
    const parsed = storedTermVersion.safeParse(doc);
    if (parsed.success) return { term: parsed.data.term, version: parsed.data.version, facts: parsed.data.facts };
    const identity = storedTermVersionIdentity.safeParse(doc);
    const stored: StoredTermVersion = identity.success ? { term: identity.data.term, version: identity.data.version, facts: null } : { term: null, version: null, facts: null };
    this.raiseRefused(subject, stored, parsed.error);
    return stored;
  }

  // WHY: riders see an older version with no error, so a refusal is a Sentry Issue as well as a log line (ADR 0010 D2).
  // The log event keeps the name it had for revisions, which the alert rules outside this repository read.
  private raiseRefused(subject: string, { term, version }: StoredTermVersion, error: z.ZodError): void {
    const ticket = this.refusedThrottle.take(`${subject}:${term ? `${term.year}-${term.kind}` : "?"}:${String(version)}`);
    if (!ticket) return;
    const issues = error.issues.map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`);
    logger.error({ event: "bus.shuttle_revision.refused", subject, term, version, issues, suppressed: ticket.suppressed }, "Published shuttle term version refused, not served");
    Sentry.captureException(new BusShuttleFactsTermVersionRefusedError(subject, term, version, issues), { tags: { collection: "content_terms" } });
  }

  private versions(): Collection<TermVersionDoc> {
    return mongoCollection<TermVersionDoc>(config.mongo.dbName, "content_terms");
  }
}
