import { datasetKind, type JsonObject } from "./kind";
import { whole } from "./slices";

export default datasetKind<JsonObject>({
  kind: "transit-tab",
  shows: "The transit tab: which buses, subway stations and links it lists, in what order and groups",
  dataset: "transit-layout",
  slice: whole(),
  alwaysThere: "the transit tab cannot open without its list",
});
