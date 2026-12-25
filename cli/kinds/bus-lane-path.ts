import { isDeepStrictEqual } from "node:util";
import { datasetKind, type JsonObject, type Problem } from "./kind";
import { whole } from "./slices";

const toRoute = ({ entryExit }: JsonObject, before: JsonObject | null | undefined): Problem[] =>
  before === undefined || isDeepStrictEqual(entryExit, before?.entryExit)
    ? []
    : [{ path: ["entryExit"], message: "check the new points before you store them: run the script that `edit` named on the same file with --check-entry-exit. A point NAVER cannot route through takes the live estimate from every run on the bus lane" }];

export default datasetKind<JsonObject>({
  kind: "bus-lane-path",
  shows: "The highway bus lane the campus shuttle's arrival estimates follow; riders never see it itself",
  dataset: "bus-lane-corridor",
  slice: whole(),
  warnings: (stored, _name, _world, before) => toRoute(stored, before),
  madeBy: "node --env-file=.env scripts/build-bus-lane-corridor.js --file <file>. It keeps entryExit, which is changed by hand",
});
