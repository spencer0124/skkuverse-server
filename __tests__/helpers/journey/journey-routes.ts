import fs from "fs";
import path from "path";

const FIXTURE = path.join(__dirname, "../../nest/journey/fixtures/journey-routes.dataset.json");

export function journeyRoutesFixture(): Record<string, any> {
  const data = JSON.parse(fs.readFileSync(FIXTURE, "utf8")) as Record<string, unknown>;
  delete data._about;
  return data;
}
