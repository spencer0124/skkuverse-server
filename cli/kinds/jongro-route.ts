import { unservedIds } from "./jongro-stations";
import { datasetKind, type JsonObject } from "./kind";
import { keysOf } from "./slices";

export default datasetKind<JsonObject>({
  kind: "jongro-route",
  shows: "A Jongno village bus's card: its color, icon, seat count and the subway lines at its stops",
  dataset: "jongro-route-attributes",
  slice: keysOf(["routes"]),
  warnings: ({ transferLinesByArsId }, name, world) => unservedIds(Object.keys(transferLinesByArsId as JsonObject).map((id) => ({ id, path: ["transferLinesByArsId", id] })), "arsId", world, name),
});
