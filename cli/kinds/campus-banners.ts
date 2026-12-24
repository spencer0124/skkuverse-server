import { datasetKind, type JsonObject } from "./kind";
import { bannersLabel } from "./labels";
import { whole } from "./slices";

export default datasetKind<JsonObject>({
  kind: "campus-banners",
  shows: "The banner carousel of the campus tab: its pictures, their order and where a tap goes",
  dataset: "campus-banners",
  slice: whole(),
  label: bannersLabel,
  alwaysThere: "the campus tab reads its carousel at every start; to show none, end each banner with endAt, and the tab leaves the carousel out",
});
