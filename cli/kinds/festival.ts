import { datasetKind, type JsonObject } from "./kind";
import { nameLabel } from "./labels";
import { itemsIn } from "./slices";

export default datasetKind<JsonObject>({
  kind: "festival",
  shows: "A festival's map: its layers, filter chips, day tabs and first camera position, without the places on it",
  dataset: "map-layer-sets",
  slice: itemsIn(["layerSets"], { id: "layerSetId" }),
  label: nameLabel,
});
