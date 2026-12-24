import { datasetKind, type JsonObject } from "./kind";
import { itemsIn } from "./slices";

export default datasetKind<JsonObject>({
  kind: "game",
  shows: "A game the app can open: its page and whether it is on",
  dataset: "games",
  slice: itemsIn(["games"]),
  label: ({ enabled }) => (enabled === true ? "on" : "off"),
});
