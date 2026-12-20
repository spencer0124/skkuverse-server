import { Injectable } from "@nestjs/common";
import { createLogThrottle } from "../../shared/log-throttle.util";
import logger from "../../infra/logger";
import type { BuildingDoc } from "../building.document";
import { BuildingRepository } from "../building.repository";
import { placeLexicon } from "./building-place.config";
import type { PlaceSpace } from "./building-place.document";
import { BuildingPlaceRepository } from "./building-place.repository";
import { toPlaceIndex } from "./building-place.rules";
import type { PlaceIndex } from "./building-place.types";

const LEXICON_GAPS_LOG_INTERVAL_MS = 60 * 60 * 1000;

@Injectable()
export class BuildingPlaceService {
  private readonly gapsThrottle = createLogThrottle(LEXICON_GAPS_LOG_INTERVAL_MS);
  private built: { buildings: readonly BuildingDoc[]; spaces: readonly PlaceSpace[]; index: PlaceIndex } | null = null;

  constructor(
    private readonly buildingRepository: BuildingRepository,
    private readonly repository: BuildingPlaceRepository,
  ) {}

  async findPlaceIndex(): Promise<PlaceIndex> {
    const [buildings, spaces] = await Promise.all([this.buildingRepository.listBuildings(), this.repository.listSpaces()]);
    if (this.built?.buildings === buildings && this.built.spaces === spaces) return this.built.index;
    const index = toPlaceIndex({ buildings, spaces }, placeLexicon);
    this.built = { buildings, spaces, index };
    this.warnLexiconGaps(index);
    return index;
  }

  private warnLexiconGaps({ unpinnedFacilities }: PlaceIndex): void {
    if (unpinnedFacilities.length === 0) return;
    const ticket = this.gapsThrottle.take(unpinnedFacilities.join("|"));
    if (!ticket) return;
    logger.warn(
      { event: "building.place.lexicon_gaps", unpinnedFacilities, suppressed: ticket.suppressed },
      "Place lexicon gaps: a facility has no pinned slug",
    );
  }
}
