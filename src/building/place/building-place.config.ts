import fs from "fs";
import path from "path";
import { parseConfigFile } from "../../infra/config-file";
import { placeLexiconFile, type PlaceLexicon } from "./building-place.schema";

const LEXICON_FILE = "place-lexicon.json";

export const placeLexicon: Readonly<PlaceLexicon> = Object.freeze(
  parseConfigFile(LEXICON_FILE, placeLexiconFile, JSON.parse(fs.readFileSync(path.join(__dirname, LEXICON_FILE), "utf8"))),
);
