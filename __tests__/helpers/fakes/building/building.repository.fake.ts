import type { BuildingRepository } from "../../../../src/building/building.repository";
import type { BuildingDoc, CampusShapeDoc } from "../../../../src/building/building.document";
import { buildingDoc } from "../../../../src/building/building.schema";
import type { Campus } from "../../../../src/building/building.types";
import type { PublicOf } from "../public-of";

export class FakeBuildingRepository implements PublicOf<BuildingRepository> {
  buildings: BuildingDoc[] = [];
  campusShapes: CampusShapeDoc[] = [];
  failWith: Error | null = null;
  private listed: { from: BuildingDoc[]; buildings: BuildingDoc[] } | null = null;

  async onModuleInit(): Promise<void> {}

  async listBuildings(campus?: Campus): Promise<readonly BuildingDoc[]> {
    if (this.failWith) throw this.failWith;
    if (this.listed?.from !== this.buildings) {
      const buildings = [...this.buildings]
        .sort((a, b) => a._id - b._id)
        .flatMap((building) => {
          const parsed = buildingDoc.safeParse(building);
          return parsed.success ? [parsed.data] : [];
        });
      this.listed = { from: this.buildings, buildings };
    }
    return campus ? this.listed.buildings.filter((b) => b.campus === campus) : this.listed.buildings;
  }

  async listCampusShapes(): Promise<readonly CampusShapeDoc[]> {
    if (this.failWith) throw this.failWith;
    return [...this.campusShapes].sort((a, b) => a.order - b.order || String(a._id).localeCompare(String(b._id)));
  }
}
