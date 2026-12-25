import { datasetKind, type JsonObject } from "./kind";
import { keysOf } from "./slices";

export default datasetKind<JsonObject>({
  kind: "jongro-stop",
  shows: "What we add to a city bus stop, by its five-digit number: English and Chinese names and its subway station",
  dataset: "bus-stops",
  slice: keysOf(["topis"], { isOptional: true }),
  label: ({ name }) => (name as { en?: string } | undefined)?.en ?? "",
});
