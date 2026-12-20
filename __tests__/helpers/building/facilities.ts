import fs from "fs";
import path from "path";

const FIXTURE = path.join(__dirname, "../../nest/building/fixtures/skkumap-facilities.json");

interface SkkumapFacilitiesFile {
  cafeterias: Array<Record<string, unknown>>;
  facility: Record<string, unknown>;
}

export function storedFacilities(): SkkumapFacilitiesFile {
  return JSON.parse(fs.readFileSync(FIXTURE, "utf8")) as SkkumapFacilitiesFile;
}
