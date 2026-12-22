import { Injectable } from "@nestjs/common";
import type { Collection } from "mongodb";
import type { z } from "zod";
import config from "../infra/config";
import { HOT_READ_MAX_TIME_MS } from "../infra/db";
import logger from "../infra/logger";
import { mongoCollection } from "../infra/mongo";
import { createLogThrottle } from "../shared/log-throttle.util";
import { TAXI_POOL_PLACES_DATASET, TAXI_POOL_LOG_INTERVAL_MS } from "./taxi-pool.constants";
import type { StoredPlaces, TaxiPoolDatasetDoc } from "./taxi-pool.document";
import { TaxiPoolPlacesReadError } from "./taxi-pool.error";
import { storedPlaces } from "./taxi-pool.schema";

@Injectable()
export class TaxiPoolRepository {
  private readonly logThrottle = createLogThrottle(TAXI_POOL_LOG_INTERVAL_MS);

  async findPlaces(): Promise<StoredPlaces | null> {
    const doc = await this.datasets()
      .findOne({ _id: TAXI_POOL_PLACES_DATASET }, { projection: { revision: 1, data: 1 }, maxTimeMS: HOT_READ_MAX_TIME_MS })
      .catch((err: unknown) => {
        throw new TaxiPoolPlacesReadError(err);
      });
    if (doc === null) return this.reportMissing();
    const parsed = storedPlaces.safeParse(doc);
    return parsed.success ? parsed.data : this.reportInvalid(doc.revision, parsed.error);
  }

  private reportMissing(): null {
    const taken = this.logThrottle.take("missing");
    if (taken) logger.error({ event: "taxi_pool.places.missing", dataset: TAXI_POOL_PLACES_DATASET, ...taken }, "Taxi-pool places dataset not found");
    return null;
  }

  private reportInvalid(revision: unknown, error: z.ZodError): null {
    const taken = this.logThrottle.take(`invalid:${String(revision)}`);
    if (!taken) return null;
    const issues = error.issues.map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`);
    logger.error(
      { event: "taxi_pool.places.invalid", dataset: TAXI_POOL_PLACES_DATASET, revision, issues, ...taken },
      "Taxi-pool places dataset fails its schema, not served",
    );
    return null;
  }

  private datasets(): Collection<TaxiPoolDatasetDoc> {
    return mongoCollection<TaxiPoolDatasetDoc>(config.content.dbName, config.content.collections.datasets);
  }
}
