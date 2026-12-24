import { datasetKind, type JsonObject } from "./kind";
import { keysOf } from "./slices";

export default datasetKind<JsonObject>({
  kind: "app-version",
  shows: "The oldest app version that still opens on ios or android; an older one must update first",
  dataset: "app-platform-gates",
  slice: keysOf([]),
  label: ({ minVersion }) => `${String(minVersion)} or newer`,
  alwaysThere: "the app asks for both platforms at every start",
});
