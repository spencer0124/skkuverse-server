import { sectionsOfHome } from "./home-layout";
import { datasetKind, type JsonObject } from "./kind";

export default datasetKind<JsonObject>({
  kind: "home-sections",
  shows: "The home tab below its banners: the tiles, the mini app feeds and the order of every section",
  dataset: "home-layout",
  slice: sectionsOfHome,
  alwaysThere: "the home tab cannot open without its sections",
});
