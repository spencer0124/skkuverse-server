/**
 * The decisions of the stop list: which campus a stop is filed under (its catalog field, else HSSC for a stop at a
 * Jongno pole, else none), and an ETag that follows the body. Where a station heads and whether riders board there
 * are the stop page's rules in src/bus/bus.rules.ts. A stop leaves the list when every route that stopped at it was a
 * shuttle service that has ended (ADR 0015, D9); a live route never ends.
 */
import type { IndexedStop, StopRoute } from "../stop-index/bus-stop-index.types";
import { toCampusPoles, toShuttleServiceIds, toStopCampus, toStopListEtag, withoutEndedServices } from "./bus-stop-list.rules";

const pole = { arsId: "01592", topisId: "100900075", stationName: "혜화역1번출구" };
const localStop = { id: "nsc-n-center", name: { ko: "N센터 앞" } };

describe("toStopCampus", () => {
  it.each<[string, Pick<IndexedStop, "localStop" | "poles">, string | null]>([
    ["a catalog stop's own campus", { localStop: { ...localStop, campus: "nsc" }, poles: [] }, "nsc"],
    ["a catalog stop's own campus over its aliased pole's", { localStop: { ...localStop, campus: "nsc" }, poles: [pole] }, "nsc"],
    ["인사캠 for a TOPIS pole", { localStop: null, poles: [pole] }, "hssc"],
    ["인사캠 for a catalog stop without one that aliases a Jongno pole", { localStop, poles: [pole] }, "hssc"],
    ["none for a catalog stop without one at no pole", { localStop, poles: [] }, null],
  ])("files %s", (_case, stop, expected) => {
    // Act & Assert
    expect(toStopCampus(stop)).toBe(expected);
  });
});

describe("toStopListEtag", () => {
  const body = { stops: [{ id: "seoul-01592", name: { ko: "혜화역1번출구", en: "혜화역1번출구", zh: "혜화역1번출구" }, coords: null, arsIds: ["01592"], campus: "hssc" as const, stopAreaId: null, routes: [] }] };

  it("is a quoted tag that stays while the body stays", () => {
    // Act
    const etag = toStopListEtag(body);

    // Assert
    expect(etag).toMatch(/^"stops-[0-9a-f]{32}"$/);
    expect(toStopListEtag(structuredClone(body))).toBe(etag);
  });

  it("changes when a stop's coordinates do", () => {
    // Arrange
    const moved = { stops: [{ ...body.stops[0]!, coords: { lat: 37.58, lng: 127 } }] };

    // Act & Assert
    expect(toStopListEtag(moved)).not.toBe(toStopListEtag(body));
  });
});

// WHY: 7800 also stops at aliased poles (docs/archive/7800-unified-arrivals-2026-10.md, section 6), and Sadang is on neither campus.
describe("toCampusPoles", () => {
  const jongroRoute = (groupId: string) => ({ kind: "jongro" as const, groupId, stationIndex: 0, towards: null, stationsVersion: "v" });

  it.each<[string, Pick<IndexedStop, "poles" | "routes">, number]>([
    ["keeps the poles of a stop a Jongno route serves", { poles: [pole], routes: [jongroRoute("jongro07")] }, 1],
    ["keeps them where 7800 serves the stop beside a Jongno route", { poles: [pole], routes: [jongroRoute("gyeonggi7800"), jongroRoute("jongro08")] }, 1],
    ["drops the poles of a stop only 7800 serves", { poles: [pole], routes: [jongroRoute("gyeonggi7800")] }, 0],
    ["drops them where only shuttles serve the stop", { poles: [pole], routes: [{ kind: "hssc", groupId: "hssc", stationIndex: 0 }] }, 0],
  ])("%s", (_case, stop, poleCount) => {
    // Act & Assert
    expect(toCampusPoles(stop)).toHaveLength(poleCount);
  });

  it("files a catalog stop without a campus that only 7800 serves under none, and a TOPIS pole of 07 under HSSC", () => {
    // Act
    const sadang = { localStop, poles: [pole], routes: [jongroRoute("gyeonggi7800")] };
    const hyehwa = { localStop: null, poles: [pole], routes: [jongroRoute("jongro07")] };

    // Assert
    expect([sadang, hyehwa].map((stop) => toStopCampus({ localStop: stop.localStop, poles: toCampusPoles(stop) }))).toEqual([null, "hssc"]);
  });
});


const shuttle = (serviceId: string): StopRoute => ({ kind: "shuttle", groupId: "commute", serviceId, routeType: "up", sequenceIndex: 0, action: "board" });
const live: StopRoute = { kind: "hssc", groupId: "hssc", stationIndex: 0 };
const stopWith = (id: string, ...routes: StopRoute[]) => ({ id, routes });

describe("toShuttleServiceIds", () => {
  it("lists each shuttle service of the stops once, in the order met, and no live route", () => {
    // Arrange
    const stops = [stopWith("a", shuttle("commute-jeongja"), live), stopWith("b", shuttle("campus-inja"), shuttle("commute-jeongja")), stopWith("c", live)];

    // Act & Assert
    expect(toShuttleServiceIds(stops)).toEqual(["commute-jeongja", "campus-inja"]);
  });
});

describe("withoutEndedServices", () => {
  const stops = [stopWith("both", shuttle("commute-jeongja"), shuttle("commute-jamsil")), stopWith("jeongja-only", shuttle("commute-jeongja")), stopWith("mixed", shuttle("commute-jeongja"), live), stopWith("live-only", live)];

  it.each<[string, string[], Array<[string, number]>]>([
    ["none has ended", [], [["both", 2], ["jeongja-only", 1], ["mixed", 2], ["live-only", 1]]],
    ["one service has ended: its routes go, and a stop left with none", ["commute-jeongja"], [["both", 1], ["mixed", 1], ["live-only", 1]]],
    ["every service has ended: only the stops a live route serves stay", ["commute-jeongja", "commute-jamsil"], [["mixed", 1], ["live-only", 1]]],
    ["a service no stop lists has ended", ["commute-dogok"], [["both", 2], ["jeongja-only", 1], ["mixed", 2], ["live-only", 1]]],
  ])("when %s", (_case, ended, kept) => {
    // Act
    const listed = withoutEndedServices(stops, new Set(ended));

    // Assert
    expect(listed.map((stop) => [stop.id, stop.routes.length])).toEqual(kept);
  });

  it("keeps a live route on a stop whose shuttle routes have ended, and leaves the input stops alone", () => {
    // Arrange
    const input = [stopWith("mixed", shuttle("commute-jeongja"), live)];

    // Act
    const [listed] = withoutEndedServices(input, new Set(["commute-jeongja"]));

    // Assert
    expect(listed!.routes).toEqual([live]);
    expect(input[0]!.routes).toHaveLength(2);
  });
});
