import { datasetKind, type JsonObject } from "./kind";
import { whole } from "./slices";

export default datasetKind<JsonObject>({
  kind: "subway-topology",
  shows: "The stops before and after each subway platform, which the arrival board's train positions use",
  dataset: "subway-topology",
  slice: whole(),
  alwaysThere: "no subway arrival board opens without it",
});
