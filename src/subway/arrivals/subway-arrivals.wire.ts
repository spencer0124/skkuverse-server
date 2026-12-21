import { z } from "zod";
import { call } from "../../shared/call.wire";
import { hexColor } from "../../shared/color.wire";
import { instant } from "../../shared/instant.wire";

/** Null for a terminus, which has no station on one side. */
const neighborStation = z.object({ id: z.string(), name: z.string() }).nullable();

const trainArrival = call.extend({
  trainNo: z.string(),
  /**
   * What the provider last reported of the train at its reported stop: `approaching` it, standing there (`arrived`) or just `departed` it; null with no report.
   * `stopsAway` counts a train approaching a stop and one standing at the stop before it alike; this tells them apart.
   */
  trainState: z.enum(["approaching", "arrived", "departed"]).nullable().optional(),
});

const directionArrivals = z.object({
  direction: z.enum(["up", "down"]),
  name: z.string(),
  previousStation: neighborStation,
  nextStation: neighborStation,
  trains: z.array(trainArrival),
});

/**
 * One character in the request language, drawn in an outlined circle; `color` is the outline's and the text's,
 * so it may be darker than the line's `color` to read as small text on a light background.
 */
const lineMarker = z.object({ text: z.string(), color: hexColor });

const subwayLine = z.object({ code: z.string(), name: z.string(), color: hexColor, marker: lineMarker });

const lineArrivals = z.object({
  line: subwayLine,
  /** The KRIC id of this line's platform at the station, `<operator>-<line>-<station>`. */
  platformId: z.string(),
  generatedAt: instant,
  directions: z.array(directionArrivals),
});

/** WGS84 degrees, the mean of the station's lines' platform points; null while the server has none for the station. */
const stationCoords = z.object({ lat: z.number(), lng: z.number() }).nullable();

export const subwayStationArrivals = z.object({
  station: z.object({ id: z.string(), name: z.string(), coords: stationCoords }),
  lines: z.array(lineArrivals),
});

export const subwayStationArrivalsMeta = z.object({
  /** The server's clock at +09:00 when it built the response, which a client's clock offset is read from. */
  serverNow: z.iso.datetime({ offset: true }),
});

export type SubwayStationArrivals = z.input<typeof subwayStationArrivals>;
export type SubwayStationArrivalsMeta = z.input<typeof subwayStationArrivalsMeta>;
