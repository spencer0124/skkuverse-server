import { datasetKind } from "./kind";
import { orderOf } from "./slices";

export default datasetKind<string[]>({
  kind: "taxi-place-order",
  shows: "The order the taxi pool lists its places in, as their ids",
  dataset: "taxi-pool-places",
  slice: orderOf(["places"]),
  label: (ids) => ids.join(", "),
  alwaysThere: "the places always have an order; remove a taxi-place instead",
});
