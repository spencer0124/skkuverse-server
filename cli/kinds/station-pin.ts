import { datasetKind, type JsonObject } from "./kind";
import { keysOf } from "./slices";

export default datasetKind<JsonObject>({
  kind: "station-pin",
  shows: "Where a subway station's pin is on the map",
  dataset: "subway-station-coords",
  slice: keysOf(["stations"]),
  label: ({ lat, lng }) => `${String(lat)}, ${String(lng)}`,
});
