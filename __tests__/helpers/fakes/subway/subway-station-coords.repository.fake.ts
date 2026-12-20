import type { StoredStationCoords } from "../../../../src/subway/station-coords/subway-station-coords.document";
import { SubwayStationCoordsReadError } from "../../../../src/subway/station-coords/subway-station-coords.error";
import type { SubwayStationCoordsRepository } from "../../../../src/subway/station-coords/subway-station-coords.repository";
import { storedStationCoords } from "../../../../src/subway/station-coords/subway-station-coords.schema";
import type { PublicOf } from "../public-of";

export class FakeSubwayStationCoordsRepository implements PublicOf<SubwayStationCoordsRepository> {
  stored: { revision: unknown; data: unknown } | null = null;
  failWith: Error | null = null;
  readCount = 0;

  storeCoords(data: unknown): number {
    const revision = typeof this.stored?.revision === "number" ? this.stored.revision + 1 : 1;
    this.stored = { revision, data: structuredClone(data) };
    return revision;
  }

  async findCoords(): Promise<StoredStationCoords | null> {
    if (this.failWith) throw new SubwayStationCoordsReadError(this.failWith);
    this.readCount += 1;
    if (this.stored === null) return null;
    const parsed = storedStationCoords.safeParse(structuredClone(this.stored));
    return parsed.success ? parsed.data : null;
  }
}
