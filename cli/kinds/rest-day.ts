import { datasetKind } from "./kind";
import { keysOf } from "./slices";

export default datasetKind<string>({
  kind: "rest-day",
  shows: "A school rest day, on which the shuttles that keep holidays do not run: MM-DD for every year, YYYY-MM-DD for one",
  dataset: "skku-rest-days",
  slice: keysOf([]),
  label: (title) => title,
});
