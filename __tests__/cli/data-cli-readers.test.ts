import { storedJongroRouteDocuments } from "../helpers/bus/bus-registry";
import { DATABASES } from "../helpers/cli/checkout";
import { DATA } from "../helpers/cli/dataset-fixtures";
import { DataCli, type Doc } from "../helpers/cli/data-cli";
import { CATALOG } from "../../cli/datasets/catalog";
import type { CheckContext } from "../../cli/datasets/catalog-types";

const TOPIS = "http://ws.bus.go.kr/api/rest";
const KEY = "readers-test-key";
const query = `serviceKey=${KEY}&busRouteId=100900004&resultType=json`;
const POLE = "100900218";
const NAME = { ko: "신분당선", en: "Shinbundang", zh: "新盆唐线" };

const route07 = storedJongroRouteDocuments().find(({ _id }) => _id === "jongro07") as unknown as Doc;
const withoutPole = (route07.stations as Doc[]).filter(({ topisId }) => topisId !== POLE);
const answer = (itemList: unknown[]) => ({ body: { msgHeader: { headerCd: "0" }, msgBody: { itemList } } });

const cli = DataCli.forThisFile({
  settings: { SEOUL_BUS_SERVICE_KEY: KEY },
  outside: {
    [`${TOPIS}/arrive/getArrInfoByRouteAll?${query}`]: answer(withoutPole.map(({ topisId, arsId, stationName }, i) => ({ stId: topisId, staOrd: String(i + 1), stNm: stationName, arsId }))),
    [`${TOPIS}/buspos/getBusPosByRtid?${query}`]: answer([{ trnstnid: route07.turnaroundTopisId }]),
  },
});
const { content, preview, refusal, storeBefore, ready } = cli;

const walk = (from: string, to: string) => ({ kind: "walk", from, to, minutes: 5, distanceM: 300, evidence: "a test" });
const addSubwayRide = (journey: Doc): void => {
  const [route] = journey.routes;
  journey.lines.push({ id: "sinbundang", source: "subway", sourceLineId: "D1", mode: "subway", name: NAME, color: "D4003B", icon: "subway" });
  route.options.push({
    id: "by-sinbundang",
    name: NAME,
    mode: "subway",
    legs: [
      walk(route.from, "subway_station:gangnam"),
      { kind: "ride", line: "sinbundang", board: { place: "subway_station:gangnam", platformId: "DX-D1-4307" }, alight: { place: "subway_station:jeongja", platformId: "DX-D1-4312" }, rideMinutes: 20, evidence: "a test" },
      walk("subway_station:jeongja", route.to),
    ],
  });
};
const skipJeongja = (table: Doc): void => table.trains.filter(({ direction }: Doc) => direction === "down").forEach((train: Doc) => void (train.stops = train.stops.filter(({ station }: Doc) => station !== "DX-D1-4312")));

describe("a change to what another dataset's rules read", () => {
  it("is refused when those rules refuse the result: a timetable under a journey", async () => {
    await storeBefore(ready({ "journey-routes": addSubwayRide }));

    const refused = await refusal({ "subway-timetable/DX-D1-weekday": skipJeongja });

    expect(refused.problems).toContainEqual(expect.objectContaining({ thing: "journey-routes", message: expect.stringContaining("no weekday train runs from DX-D1-4307 to DX-D1-4312") }));
  });

  it("is refused when it is a document of a plain collection: a Jongno list under a stop area", async () => {
    await storeBefore(ready({ "stop-area/main-gate": () => ({ id: "main-gate", name: { ko: "정문" }, stopIds: ["hssc-main-gate-out", "hssc-main-gate-in", POLE] }) }));

    const refused = await refusal({ "jongro-stop-list/jongro07": () => undefined });

    expect(refused.problems).toContainEqual(expect.objectContaining({ thing: "stop-area/main-gate", message: expect.stringContaining(`"${POLE}" is neither a stop of this dataset nor a pole`) }));
  });

  it("passes when the same edit puts the reader right", async () => {
    await storeBefore(ready({ "stop-area/main-gate": () => ({ id: "main-gate", name: { ko: "정문" }, stopIds: ["hssc-main-gate-out", "hssc-main-gate-in", POLE] }) }));

    const together = await preview({ "jongro-stop-list/jongro07": () => undefined, "stop-area/main-gate": (area) => void area.stopIds.pop() });

    expect(together.things.map(({ thing }) => thing)).toEqual(["stop-area/main-gate", "jongro-stop-list/jongro07"]);
  });

  it("passes when the reader was wrong before, in the same way", async () => {
    await storeBefore(ready({ "journey-routes": addSubwayRide }));
    const routes = cli.client.db(DATABASES.MONGO_DB_NAME_BUS_CAMPUS).collection("jongro_routes");
    await content().collection("datasets").updateOne({ _id: "journey-routes" as never }, { $set: { "data.routes.0.options.$[option].legs.1.alight.platformId": "DX-D1-4399" } }, { arrayFilters: [{ "option.id": "by-sinbundang" }] });

    const renamed = await preview({ "station-pin/jeongja": (pin) => void (pin.lat += 0.00001) });

    expect(renamed.confirm).not.toBeNull();
    expect(await routes.countDocuments()).toBeGreaterThan(0);
  });
});

describe("the rules of the catalog", () => {
  const datasets = Object.entries(CATALOG.datasets) as Array<[string, (typeof CATALOG)["datasets"][keyof (typeof CATALOG)["datasets"]]]>;

  it.each(datasets)("of %s read only what its entry declares, and declare nothing they do not read", (name, entry) => {
    const [datasetsRead, collectionsRead] = [new Set<string>(), new Set<string>()];
    const parsed = (dataset: string): unknown => {
      const { schema, parts } = CATALOG.datasets[dataset as keyof typeof DATA];
      const data = DATA[dataset as keyof typeof DATA]();
      return parts === undefined ? schema.parse(data) : Object.values(data as Doc).map((part) => parts.schema.parse(part));
    };
    const context: CheckContext = {
      storedOf: (dataset) => {
        datasetsRead.add(dataset);
        return parsed(dataset) as never;
      },
      collectionOf: (collection) => {
        collectionsRead.add(collection);
        return [] as never;
      },
    };

    entry.issuesOf?.(parsed(name) as never, context);

    expect([...datasetsRead].sort()).toEqual([...("reads" in entry ? (entry.reads ?? []) : [])].sort());
    expect([...collectionsRead].sort()).toEqual([...("collections" in entry ? (entry.collections ?? []) : [])].sort());
  });
});
