import { datasetKind, type JsonObject } from "./kind";
import { whole } from "./slices";

export default datasetKind<JsonObject>({
  kind: "bus-lane-path",
  shows: "The highway bus lane the campus shuttle's arrival estimates follow; riders never see it itself",
  dataset: "bus-lane-corridor",
  slice: whole(),
  madeBy: "node scripts/build-bus-lane-corridor.js --file <file>",
});
