import { datasetKind, type JsonObject } from "./kind";
import { whole } from "./slices";

export default datasetKind<JsonObject>({
  kind: "hssc-stations",
  shows: "The positions of the HSSC shuttle's live line, in order, with their names and subway transfers",
  dataset: "bus-stops",
  slice: whole("hssc"),
  alwaysThere: "the HSSC shuttle's live line cannot be drawn without it",
});
