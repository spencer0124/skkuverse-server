import type { Timetable } from "../../src/subway/timetable/subway-timetable.types";
import { trainChanges } from "../datasets/subway-network";
import { datasetKind } from "./kind";
import { keysOf } from "./slices";

export default datasetKind<Timetable>({
  kind: "subway-timetable",
  shows: "A subway line's timetable for one kind of day, shown when there is no live arrival",
  dataset: "subway-timetables",
  slice: keysOf([]),
  madeBy:
    "python3 -I scripts/subway-timetable/convert.py --out <folder>. Set the new file's address and revision at the top of the script first when Korail or 신분당선 posts a timetable. Lines 2, 3, 4 and 8 need SEOUL_OPENAPI_GENERAL_KEY in the environment; --only korail and --only shinbundang do not, and --line 2 builds one line",
  summarize: trainChanges,
});
