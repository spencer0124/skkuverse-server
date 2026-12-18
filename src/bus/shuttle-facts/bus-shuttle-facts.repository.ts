import { Injectable } from "@nestjs/common";
import * as Sentry from "@sentry/nestjs";
import type { Collection } from "mongodb";
import type { z } from "zod";
import config from "../../infra/config";
import { HOT_READ_MAX_TIME_MS } from "../../infra/db";
import logger from "../../infra/logger";
import { mongoCollection } from "../../infra/mongo";
import { createLogThrottle } from "../../shared/log-throttle.util";
import { REFUSED_REVISION_ISSUE_INTERVAL_MS } from "./bus-shuttle-facts.constants";
import type { ShuttleRevisionDoc } from "./bus-shuttle-facts.document";
import { BusShuttleFactsReadError, BusShuttleFactsRevisionRefusedError } from "./bus-shuttle-facts.error";
import { storedShuttleRevision } from "./bus-shuttle-facts.schema";
import type { StoredRevision } from "./bus-shuttle-facts.types";

@Injectable()
export class BusShuttleFactsRepository {
  private readonly refusedThrottle = createLogThrottle(REFUSED_REVISION_ISSUE_INTERVAL_MS);

  // WHY: a findOne over the whole collection: a subject publishes a few revisions a year, and the crawler, their only
  // writer, keeps no index on them.
  async findNewestRevision(subject: string, below: number | null): Promise<StoredRevision | null> {
    const doc = await this.revisions()
      .findOne(below === null ? { subject } : { subject, revision: { $lt: below } }, {
        projection: { _id: 0, subject: 1, revision: 1, facts: 1 },
        sort: { revision: -1 },
        maxTimeMS: HOT_READ_MAX_TIME_MS,
      })
      .catch((err: unknown) => {
        throw new BusShuttleFactsReadError(subject, err);
      });
    if (doc === null) return null;
    const parsed = storedShuttleRevision.safeParse(doc);
    if (parsed.success) return { revision: parsed.data.revision, facts: parsed.data.facts };
    const revision = Number.isInteger(doc.revision) ? doc.revision : null;
    this.raiseRefused(subject, revision, parsed.error);
    return { revision, facts: null };
  }

  // WHY: riders see an older revision with no error, so a refusal is a Sentry Issue as well as a log line (ADR 0010 D2).
  private raiseRefused(subject: string, revision: number | null, error: z.ZodError): void {
    const ticket = this.refusedThrottle.take(`${subject}:${String(revision)}`);
    if (!ticket) return;
    const issues = error.issues.map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`);
    logger.error({ event: "bus.shuttle_revision.refused", subject, revision, issues, suppressed: ticket.suppressed }, "Published shuttle revision refused, not served");
    Sentry.captureException(new BusShuttleFactsRevisionRefusedError(subject, revision, issues), { tags: { collection: "content_revisions" } });
  }

  private revisions(): Collection<ShuttleRevisionDoc> {
    return mongoCollection<ShuttleRevisionDoc>(config.mongo.dbName, "content_revisions");
  }
}
