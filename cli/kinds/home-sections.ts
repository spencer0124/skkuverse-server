import { isDeepStrictEqual } from "node:util";
import { BASE_CHIPS } from "../../src/map/layer-set/map-layer-set.constants";
import { toWebviewUrl } from "../../src/shared/webview-url.util";
import { sectionsOfHome } from "./home-layout";
import { datasetKind, type JsonObject, type Problem } from "./kind";

const urlOf = (actionType: unknown, actionValue: unknown): string => (actionType === "webview" ? (toWebviewUrl(String(actionValue)) ?? String(actionValue)) : String(actionValue));

function unlikeMapChips({ sections }: JsonObject): Problem[] {
  const all = sections as JsonObject[];
  const at = all.findIndex(({ type }) => type === "tile_grid");
  const tiles = (all[at]?.tiles ?? []) as JsonObject[];
  const chipIds = BASE_CHIPS.map(({ id }) => id);
  if (!isDeepStrictEqual(tiles.slice(0, chipIds.length).map(({ id }) => id), chipIds)) {
    return [{ path: at < 0 ? ["sections"] : ["sections", at, "tiles"], message: `the first tiles repeat the map's own shortcuts, ${chipIds.join(", ")}, in that order; change both, the map's in code, or neither` }];
  }
  return BASE_CHIPS.flatMap(({ id, label, action }, i) => {
    const tile = tiles[i] as JsonObject;
    const chip = action as { actionType: string; actionValue: string };
    const isSame = isDeepStrictEqual(tile.title, { ...label }) && tile.actionType === chip.actionType && urlOf(tile.actionType, tile.actionValue) === urlOf(chip.actionType, chip.actionValue);
    return isSame ? [] : [{ path: ["sections", at, "tiles", i], message: `is no longer the same as the map's own "${id}" shortcut, whose name is ${label.ko} and which opens ${chip.actionValue}; change both, the map's in code, or neither` }];
  });
}

export default datasetKind<JsonObject>({
  kind: "home-sections",
  shows: "The home tab below its banners: the tiles, the mini app feeds and the order of every section",
  dataset: "home-layout",
  slice: sectionsOfHome,
  warnings: unlikeMapChips,
  alwaysThere: "the home tab cannot open without its sections",
});
