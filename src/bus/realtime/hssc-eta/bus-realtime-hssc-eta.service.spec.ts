// docs/decisions/0018-hssc-arrival-estimates.md
import { BusRealtimeHsscEtaService } from "./bus-realtime-hssc-eta.service";

const NOW = new Date("2026-10-20T01:00:00Z");
const service = new BusRealtimeHsscEtaService();

describe("BusRealtimeHsscEtaService.toAnchors", () => {
  it("anchors each stop event", () => {
    // Arrange
    const event = { vehicleId: "32149", seq: 0, inout: "LEFT", eventAt: new Date("2026-10-20T00:59:50Z"), firstSeenAt: new Date("2026-10-20T00:57:00Z") };

    // Act & Assert
    expect(service.toAnchors([event])).toEqual([{ vehicleId: "32149", seq: 0, isDeparted: true, since: event.eventAt, observedAt: event.eventAt }]);
  });
});

describe("BusRealtimeHsscEtaService.toStationEtas", () => {
  it("answers the ETAs at the line's station, the turnaround being station 0", () => {
    // Arrange
    const anchor = { vehicleId: "32149", seq: 4, isDeparted: true, since: new Date("2026-10-20T00:59:50Z"), observedAt: NOW };

    // Act
    const [eta] = service.toStationEtas([anchor], 0, NOW);

    // Assert
    expect(eta).toEqual({ status: "enRoute", vehicleId: "32149", stopsAway: 1, observedAt: NOW, arrivesAt: new Date("2026-10-20T01:00:20Z") });
  });
});

describe("BusRealtimeHsscEtaService.toLapTimes", () => {
  it("answers the lap times by the line's station index", () => {
    // Arrange
    const anchor = { vehicleId: "32149", seq: 4, isDeparted: true, since: NOW, observedAt: NOW };

    // Act & Assert
    expect(service.toLapTimes(anchor, NOW)).toEqual([{ stationIndex: 0, arrivesAt: new Date("2026-10-20T01:00:30Z"), departsAt: null }]);
  });
});

describe("BusRealtimeHsscEtaService.toStationIndex", () => {
  it("answers the line's index of a seq", () => {
    // Act & Assert
    expect(service.toStationIndex(0)).toBe(6);
  });
});

describe("BusRealtimeHsscEtaService.isLayingOver, where a LEFT at the turnaround anchors the bus there with no bound", () => {
  it.each([
    ["at the turnaround, 10 min after its feed said it left", 5, 10 * 60_000, true],
    ["at 600주년(하교), just left the turnaround", 6, 0, false],
  ])("answers whether a bus %s is laying over", (_case, seq, sinceMsAgo, expected) => {
    // Arrange
    const since = new Date(NOW.getTime() - sinceMsAgo);
    const [anchor] = service.toAnchors([{ vehicleId: "32149", seq, inout: "LEFT", eventAt: since, firstSeenAt: since }]);

    // Act & Assert
    expect(service.isLayingOver(anchor!)).toBe(expected);
  });
});
