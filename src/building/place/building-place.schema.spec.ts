import fs from "fs";
import path from "path";
import { placeLexiconFile } from "./building-place.schema";

const committed = (): Record<string, unknown> => JSON.parse(fs.readFileSync(path.join(__dirname, "place-lexicon.json"), "utf8")) as Record<string, unknown>;

describe("placeLexiconFile", () => {
  it("parses the committed lexicon", () => {
    expect(placeLexiconFile.safeParse(committed()).success).toBe(true);
  });

  it.each(Object.keys(placeLexiconFile.shape))("fails without %s", (key) => {
    const lexicon = committed();
    delete lexicon[key];

    expect(placeLexiconFile.safeParse(lexicon).success).toBe(false);
  });

  it("fails on a key it does not know", () => {
    expect(placeLexiconFile.safeParse({ ...committed(), buildingAlias: [] }).success).toBe(false);
  });

  it("fails on a facility slug that is a name, not an id", () => {
    expect(placeLexiconFile.safeParse({ ...committed(), facilitySlugs: { "64": "금잔디광장" } }).success).toBe(false);
  });
});
