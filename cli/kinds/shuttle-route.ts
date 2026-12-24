import { z } from "zod";
import type { SequenceStop } from "../../src/bus/stops/bus-stops.types";
import { datasetKind } from "./kind";
import { keysOf } from "./slices";
import { localized } from "./stop-fields";

type Route = Record<string, SequenceStop[]>;

const sequenceStop = z.strictObject({
  stopId: z.string().optional().describe("The stop's id; a place that is no stop has a label instead"),
  label: localized.optional(),
  note: localized.optional().describe("Small text beside the stop"),
  detail: localized.optional(),
  action: z.enum(["board", "alight"]).describe("What riders do here"),
  timing: z.enum(["scheduled", "estimated"]).describe("Whether the timetable gives a time here or the server estimates one"),
}) satisfies z.ZodType<SequenceStop>;

export default datasetKind<Route>({
  kind: "shuttle-route",
  shows: "The stops a shuttle service calls at, in order, for each of its route types",
  dataset: "bus-stops",
  slice: keysOf(["sequences"]),
  fields: z.record(z.string(), z.array(sequenceStop)) satisfies z.ZodType<Route>,
  label: (route) =>
    Object.entries(route)
      .map(([routeType, stops]) => `${routeType} ${stops.length} stops`)
      .join(", "),
});
