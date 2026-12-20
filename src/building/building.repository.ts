import { Injectable, type OnModuleInit } from "@nestjs/common";
import type { Collection } from "mongodb";
import config from "../infra/config";
import { createCachedLoader } from "../infra/cached-loader";
import { HOT_READ_MAX_TIME_MS } from "../infra/db";
import { createLogThrottle } from "../shared/log-throttle.util";
import logger from "../infra/logger";
import { ensureIndexesAtBoot, mongoCollection } from "../infra/mongo";
import { isRecord } from "../shared/object.util";
import { parseEach } from "../shared/zod-list.util";
import { SERVED_BUILDING_FIELDS } from "./building.query";
import { BUILDING_CACHE_TTL_MS } from "./building.constants";
import { buildingDoc, campusShapeDoc } from "./building.schema";
import type { BuildingDoc, CampusShapeDoc } from "./building.document";
import type { Campus } from "./building.types";

const CAMPUS_SHAPES_TTL_MS = 5 * 60 * 1000;

const CAMPUS_SHAPES_STALE_WINDOW_MS = 60 * 60 * 1000;

const INVALID_DOCUMENTS_LOG_INTERVAL_MS = 60 * 60 * 1000;

const CAMPUS_SHAPE_FIELDS = {
  _id: 1,
  campus: 1,
  layerId: 1,
  geometry: 1,
  title: 1,
  subtitle: 1,
  skkuId: 1,
  order: 1,
} as const;

@Injectable()
export class BuildingRepository implements OnModuleInit {
  private readonly invalidShapesThrottle = createLogThrottle(INVALID_DOCUMENTS_LOG_INTERVAL_MS);

  private readonly invalidBuildingsThrottle = createLogThrottle(INVALID_DOCUMENTS_LOG_INTERVAL_MS);

  private readonly buildingsCache = createCachedLoader({
    name: "all buildings",
    ttlMs: BUILDING_CACHE_TTL_MS,
    load: async () => {
      const { valid: buildings, invalid } = parseEach(
        await this.buildings().find({}, { projection: SERVED_BUILDING_FIELDS, maxTimeMS: HOT_READ_MAX_TIME_MS }).sort({ _id: 1 }).toArray(),
        buildingDoc,
        (doc) => String(isRecord(doc) ? doc._id : undefined),
      );
      this.warnInvalidBuildings(invalid);
      return buildings;
    },
  });

  private readonly campusShapesCache = createCachedLoader({
    name: "campus shapes",
    ttlMs: CAMPUS_SHAPES_TTL_MS,
    staleWindowMs: CAMPUS_SHAPES_STALE_WINDOW_MS,
    load: async () => {
      const { valid: shapes, invalid } = parseEach(
        await this.campusShapes()
          .find({}, { projection: CAMPUS_SHAPE_FIELDS, maxTimeMS: HOT_READ_MAX_TIME_MS })
          .sort({ order: 1, _id: 1 })
          .toArray(),
        campusShapeDoc,
        (doc) => String(isRecord(doc) ? doc._id : undefined),
      );
      this.warnInvalidShapes(invalid);
      return shapes;
    },
  });

  onModuleInit(): Promise<void> {
    return ensureIndexesAtBoot("building", () => this.ensureIndexes());
  }

  private async ensureIndexes(): Promise<void> {
    const campusShapes = this.campusShapes();

    await Promise.all([
      campusShapes.createIndex({ order: 1, _id: 1 }),
      campusShapes.createIndex({ geometry: "2dsphere" }),
    ]);
  }

  async listBuildings(campus?: Campus): Promise<readonly BuildingDoc[]> {
    const buildings = await this.buildingsCache.get();
    if (!campus) return buildings;
    return buildings.filter((b) => b.campus === campus);
  }

  listCampusShapes(): Promise<readonly CampusShapeDoc[]> {
    return this.campusShapesCache.get();
  }

  private warnInvalidBuildings(invalid: readonly string[]): void {
    const ticket = invalid.length > 0 ? this.invalidBuildingsThrottle.take(invalid.join("|")) : null;
    if (!ticket) return;
    logger.warn(
      { event: "building.buildings.invalid", count: invalid.length, invalid, suppressed: ticket.suppressed },
      "Buildings left out: they do not match the document schema",
    );
  }

  private warnInvalidShapes(invalid: readonly string[]): void {
    const ticket = invalid.length > 0 ? this.invalidShapesThrottle.take(invalid.join("|")) : null;
    if (!ticket) return;
    logger.warn(
      { event: "building.campus_shapes.invalid", count: invalid.length, invalid, suppressed: ticket.suppressed },
      "Campus shapes left out: they do not match the document schema",
    );
  }

  private buildings(): Collection<BuildingDoc> {
    return mongoCollection<BuildingDoc>(config.building.dbName, config.building.collections.buildings);
  }

  private campusShapes(): Collection<CampusShapeDoc> {
    return mongoCollection<CampusShapeDoc>(config.building.dbName, config.building.collections.campusShapes);
  }
}
