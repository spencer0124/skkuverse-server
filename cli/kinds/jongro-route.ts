import { datasetKind, type JsonObject } from "./kind";
import { keysOf } from "./slices";

export default datasetKind<JsonObject>({
  kind: "jongro-route",
  shows: "A Jongno village bus's card: its color, icon, seat count and the subway lines at its stops",
  dataset: "jongro-route-attributes",
  slice: keysOf(["routes"]),
});
