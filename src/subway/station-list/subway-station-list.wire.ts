import { z } from "zod";
import { campus } from "../../shared/campus.wire";
import { hexColor } from "../../shared/color.wire";

const lineMarker = z.object({ text: z.string(), color: hexColor });

const subwayLine = z.object({ code: z.string(), name: z.string(), color: hexColor, marker: lineMarker });

/** WGS84 degrees; null while the server has none for the station, which is still listed. */
const stationCoords = z.object({ lat: z.number(), lng: z.number() }).nullable();

const listedStation = z.object({
  id: z.string(),
  title: z.string(),
  /** The campus whose riders the station serves; null for a station a journey rides through, listed under neither. */
  campus: campus.nullable(),
  lines: z.array(subwayLine),
  coords: stationCoords,
});

export const subwayStationList = z.object({
  stations: z.array(listedStation),
});

export type SubwayStationList = z.input<typeof subwayStationList>;
