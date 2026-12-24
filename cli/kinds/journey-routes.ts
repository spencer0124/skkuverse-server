import { datasetKind, type JsonObject } from "./kind";
import { whole } from "./slices";

export default datasetKind<JsonObject>({
  kind: "journey-routes",
  shows: "The ways between the campuses on the journey screen: walks, rides, transfers and their minutes",
  dataset: "journey-routes",
  slice: whole(),
  alwaysThere: "the journey screen cannot open without it",
});
