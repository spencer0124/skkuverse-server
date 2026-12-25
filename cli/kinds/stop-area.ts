import { datasetKind, type JsonObject } from "./kind";
import { nameLabel } from "./labels";
import { itemsIn } from "./slices";

export default datasetKind<JsonObject>({
  kind: "stop-area",
  shows: "Stops a few steps apart that the app shows as one place",
  dataset: "bus-stops",
  slice: itemsIn(["stopAreas"], { isOptional: true }),
  label: nameLabel,
});
