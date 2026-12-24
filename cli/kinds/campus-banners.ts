import { datasetKind, type JsonObject } from "./kind";
import { bannerCount } from "./labels";
import { whole } from "./slices";

export default datasetKind<JsonObject>({
  kind: "campus-banners",
  shows: "The banner carousel of the campus tab: its pictures, their order and where a tap goes",
  dataset: "campus-banners",
  slice: whole(),
  label: bannerCount,
  alwaysThere: "the campus tab always has its carousel",
});
