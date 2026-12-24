import { z } from "zod";
import { SEOUL_BUS_API_URL, TOPIS_ROUTES } from "../../src/bus/bus.constants";
import { toTopisFailure } from "../../src/bus/bus.rules";
import { toJongroArrivalsUrl, toJongroPositionsUrl } from "../../src/bus/realtime/jongro/bus-realtime-jongro.mapper";
import { isNoResultHeaderCd, isUsableHeaderCd, toServiceHours } from "../../src/bus/realtime/jongro/bus-realtime-jongro.rules";
import type { StationServiceHours } from "../../src/bus/registry/bus-registry.document";
import { toStationServiceHours } from "../../src/bus/registry/bus-registry.mapper";
import { toAgreedTurnaroundTopisId, toObservedStations } from "../../src/bus/registry/bus-registry.rules";
import type { ObservedStation } from "../../src/bus/registry/bus-registry.types";
import { topisRouteInfoAnswer } from "../../src/bus/route-path/bus-route-path.schema";
import { refuse, Stop } from "../output/answer";
import type { World } from "./kind";

const KEY = "{SEOUL_BUS_SERVICE_KEY}";

const arrivalRow = z.object({ stId: z.string().min(1), staOrd: z.string().min(1), stNm: z.string().min(1), arsId: z.string(), firstTm: z.string().optional(), lastTm: z.string().optional() });
const positionRow = z.object({ trnstnid: z.string().nullish() });
const stationRow = z.object({ station: z.string(), transYn: z.string() });

export interface StopList {
  turnaroundTopisId: string;
  stations: ObservedStation[];
  serviceHours?: StationServiceHours[];
}

export interface TopisStops {
  stations: ObservedStation[];
  serviceHours: StationServiceHours[];
  turnaroundTopisId: string | null;
}

const failed = (why: string): Stop => new Stop({ answer: "failed", why });

async function rowsOf<Row extends z.ZodType>(url: string, row: Row, world: World): Promise<Array<z.output<Row>>> {
  const response = await world.fetch(url);
  const body: unknown = await response.json().catch(() => null);
  const failure = toTopisFailure({ body, ...(!response.ok && { status: response.status }) });
  if (failure?.kind === "auth") throw refuse({ why: "TOPIS, Seoul's bus system, refused the key in SEOUL_BUS_SERVICE_KEY" });
  if (failure !== null) throw failed(failure.kind === "quota" ? "TOPIS, Seoul's bus system, answers no more today: the key's daily quota is used up" : `TOPIS, Seoul's bus system, is down (${response.status})`);
  const answer = topisRouteInfoAnswer.safeParse(body);
  const headerCd = answer.data?.msgHeader.headerCd;
  if (!answer.success || !isUsableHeaderCd(headerCd)) throw failed(`TOPIS, Seoul's bus system, answered no list${headerCd === undefined ? "" : ` (code ${headerCd})`}`);
  const rows = z.array(row).safeParse(isNoResultHeaderCd(headerCd) ? [] : (answer.data.msgBody?.itemList ?? []));
  if (!rows.success) throw failed("TOPIS, Seoul's bus system, answered a list in a form the server cannot read either");
  return rows.data;
}

const busRouteIdOf = (name: string): string => TOPIS_ROUTES.find(({ id }) => id === name)?.busRouteId ?? "";

export async function topisStopsOf(name: string, world: World): Promise<TopisStops> {
  const busRouteId = busRouteIdOf(name);
  const [arrivals, positions] = await Promise.all([rowsOf(toJongroArrivalsUrl(busRouteId, KEY), arrivalRow, world), rowsOf(toJongroPositionsUrl(busRouteId, KEY), positionRow, world)]);
  return {
    stations: toObservedStations(arrivals.map(({ stId, staOrd, stNm, arsId }) => ({ stationId: stId, sequence: staOrd, stationName: stNm, stationNumber: arsId }))),
    serviceHours: toStationServiceHours(arrivals.map((row) => ({ sequence: row.staOrd, ...toServiceHours(row) }))),
    turnaroundTopisId: toAgreedTurnaroundTopisId(positions.map(({ trnstnid }) => trnstnid?.trim())),
  };
}

export async function markedTurnaroundOf(name: string, world: World): Promise<string | null> {
  const rows = await rowsOf(`${SEOUL_BUS_API_URL}/busRouteInfo/getStaionByRoute?serviceKey=${KEY}&busRouteId=${busRouteIdOf(name)}&resultType=json`, stationRow, world);
  return rows.find(({ transYn }) => transYn === "Y")?.station ?? null;
}
