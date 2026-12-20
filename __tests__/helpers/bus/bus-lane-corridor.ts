import fs from "fs";
import path from "path";
import { toCorridorSnapshot } from "../../../src/bus/eta/lane/bus-eta-lane.mapper";
import type { LaneCorridorData, LaneCorridorSnapshot } from "../../../src/bus/eta/lane/bus-eta-lane.types";

const FIXTURE = path.join(__dirname, "../../nest/bus/fixtures/bus-lane-corridor.dataset.json");

export function corridorFixture(): LaneCorridorData {
  const data = JSON.parse(fs.readFileSync(FIXTURE, "utf8")) as LaneCorridorData & { _about?: string };
  delete data._about;
  return data;
}

export function corridorSnapshot(data: LaneCorridorData = corridorFixture(), revision = 1): LaneCorridorSnapshot {
  return toCorridorSnapshot({ revision, data });
}
