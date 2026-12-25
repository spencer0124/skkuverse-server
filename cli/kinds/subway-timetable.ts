import type { Timetable } from "../../src/subway/timetable/subway-timetable.types";
import { datasetKind } from "./kind";
import { keysOf } from "./slices";

const SHOWN_TRAINS = 8;

function summarize(before: Timetable, after: Timetable): string[] {
  const rowsOf = ({ trains }: Timetable): Map<string, string> => new Map(trains.map((train) => [train.trainNo, JSON.stringify(train)]));
  const [was, is] = [rowsOf(before), rowsOf(after)];
  const line = (what: string, numbers: string[]): string[] =>
    numbers.length === 0 ? [] : [`${numbers.length} ${numbers.length === 1 ? "train" : "trains"} ${what}: ${[...numbers.slice(0, SHOWN_TRAINS), ...(numbers.length > SHOWN_TRAINS ? ["..."] : [])].join(", ")}`];
  const lines = [
    ...line("changed", [...is.keys()].filter((number) => was.has(number) && was.get(number) !== is.get(number))),
    ...line("added", [...is.keys()].filter((number) => !was.has(number))),
    ...line("removed", [...was.keys()].filter((number) => !is.has(number))),
  ];
  return lines.length === 0 ? ["trains unchanged"] : lines;
}

export default datasetKind<Timetable>({
  kind: "subway-timetable",
  shows: "A subway line's timetable for one kind of day, shown when there is no live arrival",
  dataset: "subway-timetables",
  slice: keysOf([]),
  madeBy:
    "python3 -I scripts/subway-timetable/convert.py --out <folder>. Set the new file's address and revision at the top of the script first when Korail or 신분당선 posts a timetable. Lines 2, 3, 4 and 8 need SEOUL_OPENAPI_GENERAL_KEY in the environment; --only korail and --only shinbundang do not, and --line 2 builds one line",
  summarize,
});
