import { kindWorld, said } from "../../__tests__/helpers/cli/kind-world";
import { storedJongroRouteDocuments } from "../../__tests__/helpers/bus/bus-registry";
import type { JongroRouteDocument } from "../../src/bus/registry/bus-registry.document";
import type { ObservedStation } from "../../src/bus/registry/bus-registry.types";
import { Stop } from "../output/answer";
import jongroStopList from "./jongro-stop-list";
import type { Change, CollectionKind } from "./kind";
import type { StopList } from "./topis-stop-list";

const kind = jongroStopList as unknown as Required<CollectionKind<StopList, JongroRouteDocument>>;
const NAME = "jongro07";
const TOPIS = "http://ws.bus.go.kr/api/rest";
const QUERY = "serviceKey={SEOUL_BUS_SERVICE_KEY}&busRouteId=100900004&resultType=json";
const [ARRIVALS, POSITIONS, STATIONS] = [`${TOPIS}/arrive/getArrInfoByRouteAll?${QUERY}`, `${TOPIS}/buspos/getBusPosByRtid?${QUERY}`, `${TOPIS}/busRouteInfo/getStaionByRoute?${QUERY}`];
const NOW = new Date("2026-12-24T03:00:00Z");

const route = { ...storedJongroRouteDocuments().find(({ _id }) => _id === NAME)!, serviceHours: [{ sequence: 1, firstTm: "2026-12-24T06:00:00+09:00", lastTm: "2026-12-24T23:30:00+09:00" }] };
const stored = kind.documents.toValue([route], NAME);
const stop = (n: number): ObservedStation => ({ topisId: String(100900900 + n), arsId: `0190${n}`, stationName: `새 정류장 ${n}` });
const rerouted = stored.stations.map((station, i) => (i > 0 && i < 10 && station.topisId !== stored.turnaroundTopisId ? stop(i) : station));

const ok = (itemList: unknown[] | null) => ({ msgHeader: { headerCd: itemList === null ? "4" : "0", headerMsg: "" }, msgBody: { itemList } });
const arrivalsOf = (stations: readonly ObservedStation[]) => ok(stations.map(({ topisId, arsId, stationName }, i) => ({ stId: topisId, staOrd: String(i + 1), stNm: stationName, arsId, firstTm: "20261224060000", lastTm: "20261224233000" })).reverse());
const busesTurningAt = (...ids: string[]) => ok(ids.map((trnstnid) => ({ trnstnid })));
const topis = (stations: readonly ObservedStation[], buses: unknown = busesTurningAt(stored.turnaroundTopisId, stored.turnaroundTopisId), marked = stored.turnaroundTopisId) =>
  kindWorld({ answers: { [ARRIVALS]: arrivalsOf(stations), [POSITIONS]: buses, [STATIONS]: ok([{ station: "1", transYn: "N" }, { station: marked, transYn: "Y" }]) } });

const draft = (from: StopList | null, world = topis(rerouted)): Promise<StopList> => Promise.resolve(kind.draft(from, NAME, world));
const ofUndo = (after: StopList) => Promise.resolve(kind.problems({ name: NAME, before: stored, after }, kindWorld())).then(said);
const problems = async (given: Partial<Change<StopList>>, world = topis(rerouted)): Promise<string[]> => {
  const change = { name: NAME, before: stored, after: null, ...given };
  return said([...(await kind.problems(change, world)), ...(await kind.editProblems(change, world))]);
};

describe("jongro-stop-list", () => {
  it("writes back exactly the document it read, the server's own fields computed again", () => {
    expect(kind.documents.toDocuments(stored, NAME, route.syncedAt)).toEqual([route]);
  });

  it("proposes the list TOPIS answers, in its order, with the turnaround the running buses name", async () => {
    const proposed = await draft(stored);

    expect(proposed).toMatchObject({ stations: rerouted, turnaroundTopisId: stored.turnaroundTopisId });
    expect(proposed.serviceHours).toHaveLength(rerouted.length);
    expect(await problems({ after: proposed })).toEqual([]);
    expect(said(await kind.remarks(stored, NAME, topis(rerouted)))).toEqual([expect.stringMatching(/already holds the stops TOPIS lists now, \d+% changed: over 30%/)]);
    expect(said(await kind.warnings(proposed, NAME, topis(rerouted), stored))).toEqual([expect.stringMatching(/^stations: \d+% of the stops change/)]);
  });

  it("starts a missing route from TOPIS, and from the stop its station list marks while no bus runs", async () => {
    const overnight = topis(stored.stations, ok(null));

    expect(await draft(null, overnight)).toMatchObject({ stations: stored.stations, turnaroundTopisId: stored.turnaroundTopisId });
    expect(said(await kind.remarks(null, NAME, overnight))).toEqual([expect.stringContaining("is not stored")]);
  });

  it("takes the marked stop when the stored turnaround is no longer on the list", async () => {
    const elsewhere = rerouted.map((station) => (station.topisId === stored.turnaroundTopisId ? stop(77) : station));

    expect((await draft(stored, topis(elsewhere, ok(null), stop(77).topisId))).turnaroundTopisId).toBe(stop(77).topisId);
  });

  it("leaves the file as stored when TOPIS lists the same or nothing, and says that a small change needs nobody", async () => {
    const oneRenamed = stored.stations.map((station, i) => (i === 2 ? stop(1) : station));

    expect(await draft(stored, topis(stored.stations))).toBe(stored);
    expect(await draft(stored, topis([]))).toBe(stored);
    expect(said(await kind.remarks(stored, NAME, topis(stored.stations)))).toEqual([expect.stringContaining("nothing to store")]);
    expect(said(await kind.remarks(stored, NAME, topis(oneRenamed)))).toEqual([expect.stringContaining("the server follows by itself")]);
    expect(await kind.warnings({ ...stored, stations: oneRenamed }, NAME, topis(oneRenamed), stored)).toEqual([]);
  });

  it("refuses a list TOPIS does not answer at that moment, and a turnaround the buses do not take", async () => {
    const other = stored.stations.at(-1)!.topisId;

    expect(await problems({ after: stored })).toEqual([expect.stringContaining("TOPIS lists other stops than the file")]);
    expect(await problems({ after: { ...stored, turnaroundTopisId: other } }, topis(stored.stations))).toEqual([expect.stringMatching(/^turnaroundTopisId: the buses running now turn at /)]);
    expect(await problems({ after: { ...stored, turnaroundTopisId: other } }, topis(stored.stations, ok(null)))).toEqual([]);
    expect(await problems({ after: stored }, topis([]))).toEqual([expect.stringContaining("TOPIS lists no stop")]);
  });

  it("refuses a turnaround that is no stop of the list whatever the verb, and asks TOPIS nothing for an undo", async () => {
    const lost = { ...stored, turnaroundTopisId: "100900999" };

    expect(await ofUndo(lost)).toEqual([expect.stringContaining("is not one of the stops")]);
    expect(await ofUndo(stored)).toEqual([]);
  });

  it("knows only the routes of the code, and says that a new one is deployed first", () => {
    expect(["jongro02", "jongro07", "jongro08", "gyeonggi7800"].map((name) => kind.closed(name, NOW))).toEqual([null, null, null, null]);
    expect(kind.closed("jongro99", NOW)).toContain("deployed first");
  });

  it("sums a change up by stops that came, went, were renamed or renumbered, and by where it turns", () => {
    const [first, second, third, ...rest] = stored.stations as [ObservedStation, ObservedStation, ObservedStation];
    const after = { ...stored, stations: [first, stop(1), { ...third, stationName: "새 이름", arsId: "01999" }, ...rest], turnaroundTopisId: first.topisId };

    const told = kind.summarize(stored, after);

    expect(told).toEqual([
      `- stop 2  ${second.stationName} (${second.topisId})`,
      `+ stop 2  새 정류장 1 (${stop(1).topisId})`,
      `~ stop 3  ${third.stationName} -> 새 이름`,
      `~ 새 이름  number ${third.arsId} -> 01999`,
      expect.stringMatching(/^~ turns at {2}.+ -> /),
    ]);
  });

  it.each([
    ["the key is refused", { error: "Unauthorized", message: "유효하지 않은 서비스키입니다" }, 401, "refused", "SEOUL_BUS_SERVICE_KEY"],
    ["the quota is used up", { error: "Too Many Requests", message: "limit" }, 429, "failed", "quota"],
    ["TOPIS is down", "<html>", 503, "failed", "is down"],
    ["TOPIS answers an error code", { msgHeader: { headerCd: "7" } }, 200, "failed", "code 7"],
  ])("stops when %s", async (_what, body, status, answer, why) => {
    const world = { ...topis(rerouted), fetch: () => Promise.resolve(new Response(JSON.stringify(body), { status })) };

    const thrown = await draft(stored, world).catch((error: unknown) => error);

    expect(thrown).toBeInstanceOf(Stop);
    expect((thrown as Stop).details).toMatchObject({ answer, why: expect.stringContaining(why) });
  });
});
