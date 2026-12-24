import { datasetKind, type JsonObject } from "./kind";
import { keysOf } from "./slices";

const firstText = (notices: unknown): string => (notices as Array<{ text: string }> | undefined)?.[0]?.text ?? "no notice";

export default datasetKind<JsonObject>({
  kind: "shuttle-notice",
  shows: "The standing notices of a shuttle service on its timetable page, and the dates it does not run",
  dataset: "bus-service-notices",
  slice: keysOf(["services"]),
  label: ({ notices, suspend }) => `${suspend === null ? "" : "suspended, "}${firstText(notices)}`,
});
