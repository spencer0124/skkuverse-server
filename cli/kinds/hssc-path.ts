import { datasetKind, type JsonObject } from "./kind";
import { whole } from "./slices";

export default datasetKind<JsonObject>({
  kind: "hssc-path",
  shows: "The line of the HSSC shuttle on the map, as [longitude, latitude] points",
  dataset: "hssc-route-line",
  slice: whole(),
  label: ({ path }) => `${(path as unknown[]).length} points`,
});
