import { datasetKind, type JsonObject } from "./kind";
import { itemsIn } from "./slices";

export default datasetKind<JsonObject>({
  kind: "taxi-place",
  shows: "A place a taxi pool can start from or end at",
  dataset: "taxi-pool-places",
  slice: itemsIn(["places"]),
  label: ({ label }) => String(label),
});
