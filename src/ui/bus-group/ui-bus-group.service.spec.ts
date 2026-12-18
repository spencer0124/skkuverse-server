/**
 * UiBusGroupService over a fake BusConfigService and real shuttle facts on in-memory stores: the groups both transit
 * flows show are the bus config's, in its order, that are visible at the Clock's instant and not ended. A group that
 * lists services has ended once every one has (ADR 0015, D9): one still running, one between two periods, one
 * whose subject has not published, and a realtime group, which lists none, keep it. A group outside its visibility is
 * left out whether or not its services ended.
 */
import { storedBusScheduleEndedService } from "../../../__tests__/helpers/bus/bus-schedule-ended";
import { commuteShuttleRevision, shuttleRevision } from "../../../__tests__/helpers/bus/shuttle-facts";
import { FakeBusConfigService } from "../../../__tests__/helpers/fakes/bus/bus-config.service.fake";
import { asReal } from "../../../__tests__/helpers/fakes/public-of";
import type { BusConfigService } from "../../bus/config/bus-config.service";
import type { BusGroupVisibility } from "../../bus/config/bus-config.types";
import type { BusGroup } from "../../bus/config/bus-config.wire";
import type { Clock } from "../../infra/clock";
import { UiBusGroupService } from "./ui-bus-group.service";

const COMMUTE_LINES = ["jeongja", "jamsil"] as const;
// Monday 10:00 KST, after the commute pilot's last day (2026-12-18).
const AFTER_PILOT = new Date("2026-12-21T01:00:00.000Z");
const IN_PILOT = new Date("2026-12-18T03:00:00.000Z");

function realtimeGroup(id: string, visibility: BusGroupVisibility = { type: "always" }): BusGroup {
  return {
    id,
    screenType: "realtime",
    label: id,
    visibility,
    card: { themeColor: "003626", iconType: "shuttle", busTypeText: "성대", subtitle: "" },
    screen: {
      dataEndpoint: `/bus/realtime/data/${id}`,
      refreshInterval: 10,
      lastStationIndex: 0,
      stations: [],
      directions: [],
      features: [],
      liveEndpoint: `/bus/live/${id}`,
      isLoop: false,
      capabilities: { positionSource: "gps", occupancy: true, plateNumber: true, lastBus: true, lowFloor: true },
    },
  };
}

/** A schedule group listing `serviceIds`, visible as given. */
function scheduleGroup(id: string, serviceIds: readonly string[], visibility: BusGroupVisibility = { type: "always" }): BusGroup {
  const services = serviceIds.map((serviceId) => ({ serviceId, label: serviceId, endpoint: `/bus/schedule/data/${serviceId}/smart` }));
  return { ...realtimeGroup(id, visibility), screenType: "schedule", screen: { defaultServiceId: serviceIds[0]!, services, heroCard: null, routeBadges: [], features: [] } };
}

const COMMUTE = scheduleGroup("commute", COMMUTE_LINES.map((line) => `commute-${line}`));

async function shownGroupIds(now: Date, groups: BusGroup[], ...revisions: Array<Record<string, any>>): Promise<string[]> {
  const busConfig = new FakeBusConfigService();
  busConfig.busGroupsByLang.set("ko", groups);
  const clock: Clock = { now: () => now };
  const service = new UiBusGroupService(asReal<BusConfigService>(busConfig), storedBusScheduleEndedService(clock, ...revisions), clock);
  return (await service.listShownBusGroups("ko")).map((group) => group.id);
}

describe("UiBusGroupService.listShownBusGroups", () => {
  it("leaves out a group once every service it lists has ended, and keeps a realtime group, in the config's order", async () => {
    // Act
    const ids = await shownGroupIds(AFTER_PILOT, [COMMUTE, realtimeGroup("hssc")], ...COMMUTE_LINES.map((line) => commuteShuttleRevision(line)));

    // Assert
    expect(ids).toEqual(["hssc"]);
  });

  it("keeps a group while one service it lists has not ended", async () => {
    // Act
    const ids = await shownGroupIds(AFTER_PILOT, [realtimeGroup("hssc"), COMMUTE], commuteShuttleRevision("jeongja"));

    // Assert
    expect(ids).toEqual(["hssc", "commute"]);
  });

  it("keeps a group while its services lie between two periods", async () => {
    // Act
    const ids = await shownGroupIds(AFTER_PILOT, [COMMUTE], ...COMMUTE_LINES.map((line) => commuteShuttleRevision(line, { nextStartsOn: "2027-03-02" })));

    // Assert
    expect(ids).toEqual(["commute"]);
  });

  it("keeps a group while a period still covers the date", async () => {
    // Act
    const ids = await shownGroupIds(IN_PILOT, [COMMUTE], ...COMMUTE_LINES.map((line) => commuteShuttleRevision(line)));

    // Assert
    expect(ids).toEqual(["commute"]);
  });

  it("keeps a group while no subject has published, and a group whose services read an earlier period", async () => {
    // Arrange
    const campus = scheduleGroup("campus", ["campus-inja", "campus-jain"]);

    // Act
    const ids = await shownGroupIds(AFTER_PILOT, [campus, COMMUTE], shuttleRevision("shuttle.campus"));

    // Assert
    expect(ids).toEqual(["campus", "commute"]);
  });

  it("leaves out a group outside its visibility, ended or not", async () => {
    // Arrange
    const notYet = scheduleGroup("commute", ["commute-jeongja"], { type: "dateRange", from: "2027-03-02", until: "2027-06-19" });

    // Act
    const ids = await shownGroupIds(AFTER_PILOT, [notYet, realtimeGroup("hssc")]);

    // Assert
    expect(ids).toEqual(["hssc"]);
  });
});
