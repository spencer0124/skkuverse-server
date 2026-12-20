import { Injectable } from "@nestjs/common";
import type { Campus } from "../building.types";
import type { ListedCafeteria } from "./building-cafeteria-list.document";
import { BuildingCafeteriaListRepository } from "./building-cafeteria-list.repository";

@Injectable()
export class BuildingCafeteriaListService {
  constructor(private readonly repository: BuildingCafeteriaListRepository) {}

  listCafeterias(campus: Campus): Promise<readonly ListedCafeteria[]> {
    return this.repository.listCafeterias(campus);
  }
}
