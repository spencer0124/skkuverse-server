import { busStopsFixture } from "../../../__tests__/helpers/bus/bus-stops";
import { HSSC_POSITION_COUNT } from "../bus.constants";
import { busStopsDataset, storedBusStops } from "./bus-stops.schema";

const fixture = (): Record<string, any> => busStopsFixture();

function messagesOf(pushed: unknown): string[] {
  const result = busStopsDataset.safeParse(pushed);
  return result.success ? [] : result.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`);
}

const withStop = (index: number, patch: Record<string, unknown>): Record<string, any> => {
  const data = fixture();
  data.stops[index] = { ...data.stops[index], ...patch };
  return data;
};

describe("busStopsDataset", () => {
  it("passes revision 1 as it is, in its order", () => {
    const parsed = busStopsDataset.parse(fixture());

    expect(parsed).toEqual(fixture());
    expect(JSON.stringify(parsed)).toBe(JSON.stringify(fixture()));
  });

  it.each(["stops", "sequences", "hssc"])("fails a copy without %s, naming it", (field) => {
    const data = fixture();
    delete data[field];

    expect(messagesOf(data)).toEqual([expect.stringMatching(new RegExp(`^${field}: `))]);
  });

  it("passes a copy without the optional overlay, and one with an empty overlay", () => {
    expect(messagesOf({ ...fixture(), topis: {} })).toEqual([]);
    expect(messagesOf(fixture())).toEqual([]);
  });

  it.each([
    ["is not an object", []],
    ["has stops that are not a list", { ...busStopsFixture(), stops: {} }],
    ["has sequences that are not keyed by service", { ...busStopsFixture(), sequences: [] }],
    ["has a service's sequences that are not keyed by route type", { ...busStopsFixture(), sequences: { "campus-inja": [] } }],
    ["has a route type whose stops are not a list", { ...busStopsFixture(), sequences: { "campus-inja": { regular: {} } } }],
    ["has a stop that is not an object", { ...busStopsFixture(), stops: ["jeongja-exit3"] }],
  ])("fails a copy that is not the catalog's structure: one that %s", (_case, broken) => {
    expect(messagesOf(broken)).not.toEqual([]);
  });

  it("fails a stop without an id, naming its path", () => {
    const data = fixture();
    delete data.stops[0].id;

    expect(messagesOf(data)).toEqual([expect.stringMatching(/^stops\.0\.id: /)]);
  });

  it.each([
    ["an empty id", ""],
    ["an upper-case letter", "Jeongja-exit3"],
    ["an underscore", "jeongja_exit3"],
    ["a doubled hyphen", "jeongja--exit3"],
    ["a trailing hyphen", "jeongja-exit3-"],
  ])("fails a stop id with %s, naming its path", (_case, id) => {
    expect(messagesOf(withStop(0, { id }))).toEqual([expect.stringMatching(/^stops\.0\.id: /)]);
  });

  it("Reserved prefix: fails a local stop named seoul-01618, naming that stop's path", () => {
    expect(messagesOf(withStop(13, { id: "seoul-01618" }))).toEqual(['stops.13.id: must not start with "seoul-", which a TOPIS pole\'s stop id takes']);
  });

  it("passes a stop that aliases a five-digit ARS number", () => {
    expect(messagesOf(withStop(13, { arsIds: ["01618"] }))).toEqual([]);
  });

  it.each([["1618"], ["016180"], ["0161a"], [""]])("fails an alias %j that is not a five-digit ARS number, naming its path", (arsId) => {
    expect(messagesOf(withStop(13, { arsIds: [arsId] }))).toEqual(["stops.13.arsIds.0: must be a five-digit ARS number"]);
  });

  it("passes a stop that aliases a nine-digit TOPIS station id, as 7800's 성균관대학교 pole 200000162, which has no ARS number", () => {
    expect(messagesOf(withStop(13, { topisIds: ["200000162"] }))).toEqual([]);
  });

  it.each([["20000016"], ["2000001620"], ["20000016a"], [""], ["01618"]])("fails a TOPIS alias %j that is not a nine-digit station id, naming its path", (topisId) => {
    expect(messagesOf(withStop(13, { topisIds: [topisId] }))).toEqual(["stops.13.topisIds.0: must be a nine-digit TOPIS station id"]);
  });

  it("fails an overlay keyed by something other than a five-digit ARS number, naming the key", () => {
    expect(messagesOf({ ...fixture(), topis: { "1592": { subwayStationId: "hyehwa" } } })).toEqual([expect.stringMatching(/^topis\.1592: /)]);
  });

  it("passes an overlay entry with English and Chinese names and a subway station", () => {
    expect(messagesOf({ ...fixture(), topis: { "01592": { name: { en: "Hyehwa Station Exit 1", zh: "惠化站1号出口" }, subwayStationId: "hyehwa" } } })).toEqual([]);
  });

  it("fails an overlay entry with a field the overlay does not hold, naming it", () => {
    expect(messagesOf({ ...fixture(), topis: { "01592": { stationName: "혜화역1번출구" } } })).toEqual(['topis.01592: Unrecognized key: "stationName"']);
  });

  it.each([HSSC_POSITION_COUNT - 1, HSSC_POSITION_COUNT + 1])("Ten positions: fails an HSSC line of %i positions, naming the line and the count", (count) => {
    const data = fixture();
    const stations = data.hssc.stations;
    data.hssc.stations = Array.from({ length: count }, (_, index) => stations[Math.min(index, stations.length - 1)]);

    expect(messagesOf(data)).toEqual([`hssc.stations: must list exactly ${HSSC_POSITION_COUNT} positions, the count the HSSC realtime view fills`]);
  });

  it.each(["stopId", "name", "isFirstStation", "isLastStation", "isRotationStation", "transferLines"])("fails an HSSC position without %s, naming it", (field) => {
    const data = fixture();
    delete data.hssc.stations[2][field];

    expect(messagesOf(data)).toEqual([expect.stringMatching(new RegExp(`^hssc\\.stations\\.2\\.${field}: `))]);
  });

  it("passes a copy whose HSSC positions leave out the subtitle, keeping every other field", () => {
    const data = fixture();
    for (const station of data.hssc.stations) delete station.subtitle;

    const parsed = busStopsDataset.safeParse(data);

    expect(parsed.success).toBe(true);
    expect(parsed.data?.hssc.stations).toEqual(data.hssc.stations);
    expect(parsed.data?.hssc.stations.some((station) => "subtitle" in station)).toBe(false);
  });

  it("fails an HSSC position with an empty subtitle, naming it", () => {
    const data = fixture();
    data.hssc.stations[2].subtitle = "";

    expect(messagesOf(data)).toEqual([expect.stringMatching(/^hssc\.stations\.2\.subtitle: /)]);
  });

  it("fails an HSSC position with a field the line does not hold, naming it", () => {
    const data = fixture();
    data.hssc.stations[0].busType = "BusType.hsscBus";

    expect(messagesOf(data)).toEqual(['hssc.stations.0: Unrecognized key: "busType"']);
  });

  it("fails a root field the dataset does not hold, naming it", () => {
    expect(messagesOf({ ...fixture(), places: [] })).toEqual([': Unrecognized key: "places"']);
  });
});

describe("busStopsDataset reading stored stops", () => {
  it("leaves a stop's value it does not check, and a field it does not know, as stored", () => {
    const stored = withStop(0, { name: { ko: "정문", ja: "正門" }, panorama: "none", addedLater: { any: true } });

    expect(busStopsDataset.parse(stored).stops[0]).toEqual(stored.stops[0]);
  });

  it("leaves a sequence stop as stored, checking none of it", () => {
    const stored = fixture();
    stored.sequences = { "campus-inja": { regular: [{ action: "wait", addedLater: true }] } };

    expect(busStopsDataset.parse(stored).sequences).toEqual(stored.sequences);
  });
});

describe("busStopsDataset isAlightOnly on an HSSC position", () => {
  const revision2 = (): Record<string, any> => {
    const data = fixture();
    for (const station of data.hssc.stations) delete station.subtitle;
    return data;
  };

  it("parses revision 2 as it is, adding no isAlightOnly key", () => {
    const parsed = busStopsDataset.parse(revision2());

    expect(JSON.stringify(parsed)).toBe(JSON.stringify(revision2()));
    expect(parsed.hssc.stations.some((station) => "isAlightOnly" in station)).toBe(false);
  });

  it.each([true, false])("keeps isAlightOnly %s on a position", (isAlightOnly) => {
    const data = revision2();
    data.hssc.stations[3].isAlightOnly = isAlightOnly;

    const parsed = busStopsDataset.parse(data);

    expect(parsed.hssc.stations[3]?.isAlightOnly).toBe(isAlightOnly);
    expect(parsed.hssc.stations[4]).not.toHaveProperty("isAlightOnly");
  });

  it.each([["the string true", "true"], ["one", 1], ["null", null]])("fails an isAlightOnly that is %s, naming its path", (_case, isAlightOnly) => {
    const data = revision2();
    data.hssc.stations[3].isAlightOnly = isAlightOnly;

    expect(messagesOf(data)).toEqual([expect.stringMatching(/^hssc\.stations\.3\.isAlightOnly: /)]);
  });

  it("passes the two drop-off-only stops of the 하교 direction flagged true, and a pass-through position flagged false", () => {
    const data = revision2();
    data.hssc.stations[3].isAlightOnly = true;
    data.hssc.stations[4].isAlightOnly = true;
    data.hssc.stations[5].isAlightOnly = false;

    expect(messagesOf(data)).toEqual([]);
  });

  it.each([5, 7])("Pass-through flagged drop-off only: refuses the 혜화동로터리 position %i, where no one gets off, naming its path", (index) => {
    const data = revision2();
    data.hssc.stations[index].isAlightOnly = true;

    expect(messagesOf(data)).toEqual([`hssc.stations.${index}.isAlightOnly: a position with no stop is passed without stopping, so it cannot be drop-off only`]);
  });
});

describe("busStopsDataset: a stop's campus", () => {
  it.each(["hssc", "nsc"])("keeps campus %s", (campus) => {
    const data = withStop(0, { campus });

    const parsed = busStopsDataset.parse(data);

    expect(parsed.stops[0]!.campus).toBe(campus);
  });

  it("passes a stop without campus, which the stored revision has none of", () => {
    const parsed = busStopsDataset.parse(fixture());

    expect(parsed.stops.some((stop) => "campus" in stop)).toBe(false);
  });

  it.each(["seoul", "HSSC", 1])("fails campus %s, naming it", (campus) => {
    expect(messagesOf(withStop(0, { campus }))).toEqual([expect.stringMatching(/^stops\.0\.campus: /)]);
  });
});

describe("busStopsDataset: stop areas", () => {
  const area = (patch: Record<string, unknown> = {}) => ({ id: "hyehwa-exit1", name: { ko: "혜화역 1번 출구", en: "Hyehwa Stn. Exit 1" }, stopIds: ["hssc-hyehwa-exit1", "seoul-01592"], ...patch });
  const withAreas = (...stopAreas: unknown[]): Record<string, any> => ({ ...fixture(), stopAreas });

  it("passes a copy with an area, in its order", () => {
    const data = withAreas(area());

    const parsed = busStopsDataset.parse(data);

    expect(JSON.stringify(parsed)).toBe(JSON.stringify(data));
  });

  it("passes a copy with no areas, and one with an empty list", () => {
    expect([messagesOf(fixture()), messagesOf(withAreas())]).toEqual([[], []]);
  });

  it.each([
    ["an id under the TOPIS prefix", { id: "seoul-01592" }, /^stopAreas\.0\.id: /],
    ["an id outside the stop id grammar", { id: "Hyehwa Exit" }, /^stopAreas\.0\.id: /],
    ["one member", { stopIds: ["hssc-hyehwa-exit1"] }, /^stopAreas\.0\.stopIds: /],
    ["a member outside the stop id grammar", { stopIds: ["hssc-hyehwa-exit1", "Seoul 01592"] }, /^stopAreas\.0\.stopIds\.1: /],
    ["a name without its Korean text", { name: { en: "Hyehwa" } }, /^stopAreas\.0\.name\.ko: /],
    ["a blank English name", { name: { ko: "혜화역", en: " " } }, /^stopAreas\.0\.name\.en: /],
    ["the id of a stop", { id: "hssc-hyehwa-exit1" }, /^stopAreas\.0\.id: "hssc-hyehwa-exit1" is a stop id too$/],
    ["a field an area does not hold", { coords: { lat: 37.58, lng: 127 } }, /^stopAreas\.0: /],
  ])("fails an area with %s, naming it", (_case, patch, path) => {
    expect(messagesOf(withAreas(area(patch)))).toEqual([expect.stringMatching(path)]);
  });
});

describe("busStopsDataset: stop area ids", () => {
  it("fails the second of two areas with one id, naming it", () => {
    const data = { ...fixture(), stopAreas: [0, 1].map(() => ({ id: "hyehwa", name: { ko: "혜화" }, stopIds: ["hssc-hyehwa-exit1", "seoul-01592"] })) };

    expect(messagesOf(data)).toEqual(['stopAreas.1.id: "hyehwa" is the id of an earlier area too']);
  });
});

describe("busStopsDataset: a slug holds a letter, which a nine-digit pole id can never take", () => {
  const LETTER_MESSAGE = "must hold a letter, so it is never a TOPIS pole's numeric stop id";

  it.each([["100900075"], ["01592"], ["2026-10"]])("fails a stop id %j with no letter, naming its path", (id) => {
    expect(messagesOf(withStop(0, { id }))).toEqual([`stops.0.id: ${LETTER_MESSAGE}`]);
  });

  it("fails a stop area id with no letter, naming its path", () => {
    const data = { ...fixture(), stopAreas: [{ id: "100900075", name: { ko: "혜화" }, stopIds: ["hssc-hyehwa-exit1", "100900075"] }] };

    expect(messagesOf(data)).toEqual([`stopAreas.0.id: ${LETTER_MESSAGE}`]);
  });

  it("passes stop area members named by a station id, a legacy id and a slug", () => {
    const data = { ...fixture(), stopAreas: [{ id: "hyehwa", name: { ko: "혜화" }, stopIds: ["100900075", "seoul-01592", "hssc-hyehwa-exit1"] }] };

    expect(messagesOf(data)).toEqual([]);
  });

  it("refuses at read a stored revision whose stop id has no letter", () => {
    const parsed = storedBusStops.safeParse({ revision: 1, data: withStop(0, { id: "100900075" }) });

    expect(parsed.error?.issues.map((issue) => issue.message)).toEqual([LETTER_MESSAGE]);
  });
});

describe("storedBusStops", () => {
  it("passes the stored document of revision 1", () => {
    const parsed = storedBusStops.safeParse({ revision: 1, data: fixture() });

    expect(parsed.success).toBe(true);
  });

  it.each(["revision", "data"])("fails a stored document without %s", (field) => {
    const doc: Record<string, unknown> = { revision: 1, data: fixture() };
    delete doc[field];

    const parsed = storedBusStops.safeParse(doc);

    expect(parsed.success).toBe(false);
  });
});
