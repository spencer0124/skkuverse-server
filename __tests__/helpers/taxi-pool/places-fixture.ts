import fs from "fs";
import path from "path";

const FIXTURE = path.join(__dirname, "../../nest/taxi-pool/fixtures/taxi-pool-places.dataset.json");

export interface PlacesData {
  places: Array<Record<string, unknown>>;
}

export function placesDataset(): PlacesData {
  const dataset = JSON.parse(fs.readFileSync(FIXTURE, "utf8")) as PlacesData & { _about?: string };
  delete dataset._about;
  return dataset;
}
