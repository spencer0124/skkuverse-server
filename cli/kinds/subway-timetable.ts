import type { Timetable } from "../../src/subway/timetable/subway-timetable.types";
import { trainChanges } from "../datasets/subway-network";
import { datasetKind } from "./kind";
import { keysOf } from "./slices";

export default datasetKind<Timetable>({
  kind: "subway-timetable",
  shows: "A subway line's timetable for one kind of day, shown when there is no live arrival",
  dataset: "subway-timetables",
  slice: keysOf([]),
  madeBy: "python3 -I scripts/subway-timetable/convert.py --out <folder of the files>",
  summarize: trainChanges,
});
