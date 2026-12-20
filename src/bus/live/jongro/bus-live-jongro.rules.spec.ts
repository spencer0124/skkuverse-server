// docs/decisions/0019-bus-live-api.md
// docs/decisions/0022-journey-and-call-spec.md
import { jongroArrivalBus, jongroPositionDoc } from "../../../../__tests__/helpers/bus/bus-cache-docs";
import type { StopCall } from "../../../shared/call.types";
import type { JongroBusTracking, TrackedPosition } from "../../realtime/group/bus-realtime-group.types";
import type { RealtimeArrival } from "../../realtime/group/bus-realtime-group.wire";
import {
  toJongroCall,
  toLowFloor,
  toNearestSlot,
  toOccupancy,
  toOlderInstant,
  toPlateNumber,
  toStationOperation,
  toStationCalls,
  toVehicleStates,
  withVehicleState,
} from "./bus-live-jongro.rules";

const MADE_AT_MS = Date.parse("2026-10-20T00:59:00Z");

const realtimeArrival = (extra: Partial<RealtimeArrival> = {}): RealtimeArrival => ({
  minutes: 3,
  stopsAway: 2,
  state: "running",
  isLastBus: false,
  carNumber: "5537",
  crowding: "relaxed",
  passengerCount: 9,
  message: "3분5초후[2번째 전]",
  ...extra,
});
const slot = (arrival: Partial<RealtimeArrival> = {}, travelSeconds: number | null = 185, bus = jongroArrivalBus()) => ({ bus, arrival: realtimeArrival(arrival), travelSeconds });

describe("toJongroCall", () => {
  it("serves a running bus en route at mkTm plus its travel time, TOPIS's prediction", () => {
    // Act & Assert
    expect(toJongroCall(slot(), MADE_AT_MS)).toEqual({
      status: "enRoute",
      expectedArrivalAt: new Date("2026-10-20T10:02:05+09:00"),
      expectedDepartureAt: null,
      scheduledArrivalAt: null,
      scheduledDepartureAt: null,
      basis: "provider",
      stopsAway: 3,
      isLastRun: false,
      vehicleId: "100000103",
      providerText: "3분5초후[2번째 전]",
      runId: null,
      headsign: null,
      isFirstRun: null,
      isExpress: null,
    });
  });

  it.each([
    ["arriving", 40, "arriving", "2026-10-20T09:59:40+09:00"],
    ["arriving", null, "arriving", null],
    ["waiting", 240, "waitingToDepart", null],
    ["unknown", 120, "unknown", null],
    ["running", null, "unknown", null],
  ] as const)("serves TOPIS state %s with %s seconds as %s at %s", (state, travelSeconds, status, expectedArrivalAt) => {
    // Act
    const call = toJongroCall(slot({ state }, travelSeconds), MADE_AT_MS);

    // Assert
    expect(call).toMatchObject({ status, expectedArrivalAt: expectedArrivalAt === null ? null : new Date(expectedArrivalAt) });
  });

  it("serves no instant when the row's mkTm did not parse", () => {
    // Act & Assert
    expect(toJongroCall(slot(), null)).toMatchObject({ status: "unknown", expectedArrivalAt: null });
  });

  it.each(["ended", "noInfo"] as const)("serves no arrival for %s, which is the station's operation", (state) => {
    // Act & Assert
    expect(toJongroCall(slot({ state }), MADE_AT_MS)).toBeNull();
  });

  it("names no vehicle for a slot TOPIS names none for", () => {
    // Act
    const call = toJongroCall(slot({ state: "waiting", stopsAway: null, carNumber: null }, null, jongroArrivalBus({ vehId: "0" })), MADE_AT_MS);

    // Assert
    expect(call).toMatchObject({ vehicleId: null, stopsAway: null });
  });
});

describe("toJongroCall stops away", () => {
  it.each([
    [{ staOrd: 3, sectOrd: 3, arrmsg: "곧 도착" }, 0, 1],
    [{ staOrd: 12, sectOrd: 11, arrmsg: "2분19초후[1번째 전]" }, 1, 2],
    [{ staOrd: 16, sectOrd: 3, arrmsg: "12분41초후[13번째 전]" }, 13, 14],
  ])("counts TOPIS's %j (staOrd − sectOrd %i) as %i, its next stop being 1", (fields, topisCount, stopsAway) => {
    // Arrange
    const counted = slot({ stopsAway: topisCount, message: fields.arrmsg }, 60, jongroArrivalBus(fields));

    // Act & Assert
    expect(toJongroCall(counted, MADE_AT_MS)?.stopsAway).toBe(stopsAway);
  });
});

const named = (extra: Partial<StopCall> = {}): StopCall => ({
  status: "arriving",
  expectedArrivalAt: new Date("2026-10-20T09:59:40+09:00"),
  ...{ expectedDepartureAt: null, scheduledArrivalAt: null, scheduledDepartureAt: null },
  basis: "provider",
  stopsAway: 1,
  isLastRun: false,
  vehicleId: "100000103",
  providerText: "곧 도착",
  ...{ runId: null, headsign: null, isFirstRun: null, isExpress: null },
  ...extra,
});
const vehicleStatesOf = (standing: Array<[string, number]>, lastBusIds: string[], namedVehicleIds: string[] = ["100000103"]) => ({
  standingStationIndexById: new Map(standing),
  lastBusIds: new Set(lastBusIds),
  namedVehicleIds: new Set(namedVehicleIds),
});

describe("withVehicleState", () => {
  it.each([
    ["not the last bus", vehicleStatesOf([], []), { status: "arriving", stopsAway: 1, isLastRun: false }],
    ["the last bus by another row", vehicleStatesOf([], ["100000103"]), { status: "arriving", stopsAway: 1, isLastRun: true }],
  ] as const)("serves a bus that is %s with the vehicle's flag, its status and stops away the row's", (_case, vehicleStates, expected) => {
    // Act & Assert
    expect(withVehicleState(named(), vehicleStates)).toMatchObject(expected);
  });

  it("keeps the slot's own flag on an arrival that names no vehicle", () => {
    // Act & Assert
    expect(withVehicleState(named({ vehicleId: null, stopsAway: null, isLastRun: true, status: "waitingToDepart" }), vehicleStatesOf([], []))).toMatchObject({
      status: "waitingToDepart",
      stopsAway: null,
      isLastRun: true,
    });
  });
});

describe("toStationCalls, where a bus standing at a station is arriving until it leaves and TOPIS drops it from that station's row", () => {
  const standingCall = { status: "arriving", expectedArrivalAt: null, expectedDepartureAt: null, scheduledArrivalAt: null, scheduledDepartureAt: null, basis: "provider", stopsAway: 0, runId: null, headsign: null, isFirstRun: null, isExpress: null };
  const behind = named({ status: "enRoute", expectedArrivalAt: new Date("2026-10-20T10:02:00+09:00"), stopsAway: 3, vehicleId: "100000104", providerText: "3분후[2번째 전]" });
  const waitingSlot = named({ status: "waitingToDepart", expectedArrivalAt: null, stopsAway: null, vehicleId: null, providerText: "출발대기" });

  it("serves a bus standing here that the row dropped first, arriving and 0 stops away, then the row's first slot, two at most", () => {
    // Act
    const calls = toStationCalls([behind, waitingSlot], 4, vehicleStatesOf([["100000103", 4]], [], ["100000104"]));

    // Assert
    expect(calls).toEqual([
      { ...standingCall, isLastRun: null, vehicleId: "100000103", providerText: null },
      { ...behind, isLastRun: false },
    ]);
  });

  it("serves the row's slot naming the bus standing here as that bus, arriving and 0 stops away, and lists it once", () => {
    // Act
    const calls = toStationCalls([behind, named()], 4, vehicleStatesOf([["100000103", 4]], ["100000103"], ["100000103", "100000104"]));

    // Assert
    expect(calls).toEqual([
      { ...standingCall, isLastRun: true, vehicleId: "100000103", providerText: "곧 도착" },
      { ...behind, isLastRun: false },
    ]);
  });

  it.each([
    ["the station before", 3],
    ["the station after", 5],
  ])("leaves the row as TOPIS sent it for a bus standing at %s", (_case, standingIndex) => {
    // Act
    const calls = toStationCalls([named(), behind], 4, vehicleStatesOf([["100000103", standingIndex]], [], ["100000103", "100000104"]));

    // Assert
    expect(calls.map(({ status, stopsAway, vehicleId }) => [status, stopsAway, vehicleId])).toEqual([
      ["arriving", 1, "100000103"],
      ["enRoute", 3, "100000104"],
    ]);
  });

  it("serves two buses standing here before the row, cut at two", () => {
    // Act
    const calls = toStationCalls([behind], 4, vehicleStatesOf([["100000101", 4], ["100000102", 4]], [], ["100000104"]));

    // Assert
    expect(calls.map(({ status, stopsAway, vehicleId }) => [status, stopsAway, vehicleId])).toEqual([
      ["arriving", 0, "100000101"],
      ["arriving", 0, "100000102"],
    ]);
  });

  it("cuts the row at two when no bus stands here", () => {
    // Act
    const calls = toStationCalls([named(), behind, waitingSlot], 4, vehicleStatesOf([], [], ["100000103", "100000104"]));

    // Assert
    expect(calls.map(({ vehicleId }) => vehicleId)).toEqual(["100000103", "100000104"]);
  });
});

describe("toVehicleStates", () => {
  const trackedAs = (status: JongroBusTracking["status"], sequence: string, vehicleId: string): TrackedPosition => ({
    position: jongroPositionDoc({ sequence, vehicleId }),
    tracking: { status, vehicleId } as JongroBusTracking,
    checkedAt: new Date(MADE_AT_MS),
  });
  const row = (stationIndex: number, ...slots: ReturnType<typeof slot>[]) => ({ stationIndex, madeAtMs: MADE_AT_MS, slots });
  const of = (vehId: string, isLastBus: boolean, stopsAway: number | null = 2) => slot({ isLastBus, stopsAway }, 60, jongroArrivalBus({ vehId }));

  it("places a bus at the stop where its position stands, and no bus in transit or waiting", () => {
    // Arrange
    const positions = [trackedAs("atStop", "5", "100000101"), trackedAs("running", "8", "100000102"), trackedAs("waiting", "1", "100000103")];

    // Act
    const { standingStationIndexById } = toVehicleStates({ rows: [], positions });

    // Assert
    expect([...standingStationIndexById]).toEqual([["100000101", 4]]);
  });

  it.each([
    [[true, false], true],
    [[false, true], true],
    [[false, false], false],
  ])("calls a bus whose rows read %j the last bus: %s", (flags, isLastBus) => {
    // Arrange
    const rows = flags.map((flag, index) => row(index + 2, of("100000103", flag)));

    // Act
    const { lastBusIds } = toVehicleStates({ rows, positions: [] });

    // Assert
    expect(lastBusIds.has("100000103")).toBe(isLastBus);
  });

  it("calls no vehicle the last bus from a slot that names none", () => {
    // Act
    const { lastBusIds } = toVehicleStates({ rows: [row(2, of("0", true, null))], positions: [] });

    // Assert
    expect([...lastBusIds]).toEqual([]);
  });
});

describe("toStationOperation", () => {
  it.each([
    [["running"], "running"],
    [["ended", "ended"], "ended"],
    [["ended"], "ended"],
    [["noInfo", "noInfo"], "noData"],
    [["ended", "noInfo"], "noData"],
    [["running", "ended"], "running"],
    [["waiting"], "running"],
    [[], "noData"],
  ] as const)("slots %j → %s", (states, expected) => {
    // Act & Assert
    expect(toStationOperation(states.map((state) => slot({ state })))).toBe(expected);
  });
});

describe("toNearestSlot", () => {
  const at = (staOrd: number) => slot({}, 60, jongroArrivalBus({ staOrd }));

  it("takes the row of the vehicle's next stop", () => {
    // Act & Assert
    expect(toNearestSlot([at(3), at(8), at(7)], 6)?.bus.staOrd).toBe(7);
  });

  it("takes the first row in station order when none is its next stop, or its position is unknown", () => {
    // Act & Assert
    expect([toNearestSlot([at(9), at(3)], 6)?.bus.staOrd, toNearestSlot([at(9), at(3)], null)?.bus.staOrd]).toEqual([3, 3]);
  });

  it("answers none when no row names the vehicle", () => {
    // Act & Assert
    expect(toNearestSlot([], 6)).toBeUndefined();
  });
});

describe("toOccupancy", () => {
  it.each([
    [{ crowding: "relaxed", passengerCount: 9 }, { level: "relaxed", passengerCount: 9 }],
    [{ crowding: "crowded", passengerCount: null }, { level: "crowded", passengerCount: null }],
    [{ crowding: null, passengerCount: null }, null],
  ] as const)("%j → %j", (fields, expected) => {
    // Act & Assert
    expect(toOccupancy(realtimeArrival(fields))).toEqual(expected);
  });
});

describe("toPlateNumber", () => {
  it.each([
    ["서울74사5537", "서울74사5537"],
    [" 서울74사5537 ", "서울74사5537"],
    [" ", null],
    ["", null],
  ])("%j → %j", (plainNo, expected) => {
    // Act & Assert
    expect(toPlateNumber(plainNo)).toBe(expected);
  });
});

describe("toOlderInstant", () => {
  const [earlier, later] = [new Date("2026-10-20T00:59:30Z"), new Date("2026-10-20T00:59:55Z")];

  it.each([
    [earlier, later, earlier],
    [later, earlier, earlier],
    [null, later, later],
    [earlier, null, earlier],
    [null, null, null],
  ])("%s and %s → %s", (a, b, expected) => {
    // Act & Assert
    expect(toOlderInstant(a, b)).toEqual(expected);
  });
});

describe("toLowFloor", () => {
  it.each([
    ["lowFloor", true],
    ["general", false],
    ["articulated", null],
    [undefined, null],
  ] as const)("%j → %j", (busType, expected) => {
    // Act & Assert
    expect(toLowFloor(busType)).toBe(expected);
  });
});
