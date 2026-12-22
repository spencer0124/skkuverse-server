import fs from "fs";
import path from "path";

const FIXTURE = path.join(__dirname, "../../nest/taxi-pool/fixtures/taxi-pool-departure-spots.dataset.json");

export interface DepartureSpotsData {
  departureSpots: Array<Record<string, unknown>>;
}

export function departureSpotsDataset(): DepartureSpotsData {
  const dataset = JSON.parse(fs.readFileSync(FIXTURE, "utf8")) as DepartureSpotsData & { _about?: string };
  delete dataset._about;
  return dataset;
}
