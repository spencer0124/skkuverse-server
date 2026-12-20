import { Injectable } from "@nestjs/common";
import type { BuildingDoc, CampusShapeDoc } from "./building.document";
import { BuildingRepository } from "./building.repository";

@Injectable()
export class BuildingService {
  constructor(private readonly repository: BuildingRepository) {}

  listAllBuildings(): Promise<readonly BuildingDoc[]> {
    return this.repository.listBuildings();
  }

  listAllCampusShapes(): Promise<readonly CampusShapeDoc[]> {
    return this.repository.listCampusShapes();
  }
}
