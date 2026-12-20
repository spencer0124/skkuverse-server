import fs from "fs";
import path from "path";

const FIXTURE = path.join(__dirname, "../../nest/building/fixtures/skkumap-facility-rows.json");

export interface FacilityRowsFile {
  _about: string;
  printer: Record<string, unknown>;
  pcRoom: Record<string, unknown>;
  lounge: Record<string, unknown>;
  atmWithoutFloor: Record<string, unknown>;
  otherBuilding: Record<string, unknown>;
  withoutName: Record<string, unknown>;
}

export function facilityRows(): FacilityRowsFile {
  return JSON.parse(fs.readFileSync(FIXTURE, "utf8")) as FacilityRowsFile;
}
