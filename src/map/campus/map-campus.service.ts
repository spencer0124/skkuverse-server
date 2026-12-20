import { Injectable } from "@nestjs/common";
import type { CampusShapeDoc } from "../../building/building.document";
import { BuildingService } from "../../building/building.service";
import { createLogThrottle } from "../../shared/log-throttle.util";
import logger from "../../infra/logger";
import type { MapOverlay } from "../map.wire";
import { SHAPES_SKIPPED_LOG_INTERVAL_MS } from "./map-campus.constants";
import { toCampusBuildingOverlays, toFallbackOverlays, toShapeOverlay } from "./map-campus.mapper";
import { shapeSkipReason } from "./map-campus.rules";
import type { CampusOverlays } from "./map-campus.types";

@Injectable()
export class MapCampusService {
  private readonly skippedThrottle = createLogThrottle(SHAPES_SKIPPED_LOG_INTERVAL_MS);

  constructor(private readonly buildings: BuildingService) {}

  async getCampusOverlays(): Promise<CampusOverlays> {
    const [buildings, shapes] = await Promise.all([this.buildingOverlays(), this.shapeOverlays()]);
    return { overlays: [...buildings.overlays, ...shapes], degraded: buildings.degraded };
  }

  private async buildingOverlays(): Promise<CampusOverlays> {
    const buildings = await this.buildings.listAllBuildings();
    if (buildings.length === 0) return { overlays: toFallbackOverlays(), degraded: true };
    return { overlays: toCampusBuildingOverlays(buildings), degraded: false };
  }

  private async shapeOverlays(): Promise<MapOverlay[]> {
    try {
      return this.toDrawableShapes(await this.buildings.listAllCampusShapes());
    } catch (err) {
      logger.warn({ event: "map.campus.shapes_failed", err }, "Campus shapes failed; serving buildings only");
      return [];
    }
  }

  private toDrawableShapes(shapes: readonly CampusShapeDoc[]): MapOverlay[] {
    const reasons = shapes.map(shapeSkipReason);
    const skipped = reasons.filter((reason): reason is string => reason !== null);
    const ticket = skipped.length > 0 ? this.skippedThrottle.take(skipped.join("|")) : null;
    if (ticket) {
      logger.warn(
        { event: "map.campus.shapes_skipped", count: skipped.length, skipped, suppressed: ticket.suppressed },
        "Campus shapes skipped",
      );
    }
    return shapes.filter((_, index) => reasons[index] === null).map(toShapeOverlay);
  }
}
