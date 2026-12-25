import { bannersOfHome } from "./home-layout";
import { datasetKind, type JsonObject } from "./kind";
import { bannersLabel } from "./labels";

export default datasetKind<JsonObject>({
  kind: "home-banners",
  shows: "The banner carousel at the top of the home tab: its pictures, their order and where a tap goes",
  dataset: "home-layout",
  slice: bannersOfHome,
  label: bannersLabel,
  alwaysThere: "the home tab always has its carousel; to show nothing of ours, leave only the default banner in it",
});
