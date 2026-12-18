/**
 * `facilities` rows of `kind: "facility"` for the building detail's route tests
 * (fixtures/skkumap-facility-rows.json of building), unparsed, so the fake
 * repository parses them as the real read does.
 */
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

/** Six hand-written rows (a printer, a PC room, a lounge, an ATM with no floor, a row of building 101, a row with no name), fresh copies. */
export function facilityRows(): FacilityRowsFile {
  return JSON.parse(fs.readFileSync(FIXTURE, "utf8")) as FacilityRowsFile;
}
