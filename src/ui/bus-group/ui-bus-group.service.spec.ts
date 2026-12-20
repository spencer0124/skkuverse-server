/**
 * UiBusGroupService over a fake BusConfigService and real shuttle facts on in-memory stores: the groups both transit
 * flows show are the bus config's, in its order, that are visible at the Clock's instant and not ended. A group that
 * lists services has ended once every one has (ADR 0015, D9): one still running, one between two records, one
 * whose subject has not published, a continuous one whose term has no record, and a realtime group, which lists none,
 * keep it. A group outside its visibility is left out whether or not its services ended. Of the groups it is given, it
 * names those whose every service shows a term the school has not posted, for the home card's mark.
 */
import { storedBusScheduleEndedService } from "../../../__tests__/helpers/bus/bus-schedule-ended";
import { storedBusScheduleNotPostedService } from "../../../__tests__/helpers/bus/bus-schedule-not-posted";
import { campusTermVersions, commuteTermVersions } from "../../../__tests__/helpers/bus/shuttle-facts";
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

function serviceOver(now: Date, groups: BusGroup[], termVersions: Array<Record<string, any>>): UiBusGroupService {
  const busConfig = new FakeBusConfigService();
  busConfig.busGroupsByLang.set("ko", groups);
  const clock: Clock = { now: () => now };
  return new UiBusGroupService(asReal<BusConfigService>(busConfig), storedBusScheduleEndedService(clock, ...termVersions), storedBusScheduleNotPostedService(clock, ...termVersions), clock);
}

async function shownGroupIds(now: Date, groups: BusGroup[], ...termVersions: Array<Record<string, any>>): Promise<string[]> {
  return (await serviceOver(now, groups, termVersions).listShownBusGroups("ko")).map((group) => group.id);
}

describe("UiBusGroupService.listShownBusGroups", () => {
  it("leaves out a group once every service it lists has ended, and keeps a realtime group, in the config's order", async () => {
    // Act
    const ids = await shownGroupIds(AFTER_PILOT, [COMMUTE, realtimeGroup("hssc")], ...COMMUTE_LINES.flatMap((line) => commuteTermVersions(line)));

    // Assert
    expect(ids).toEqual(["hssc"]);
  });

  it("keeps a group while one service it lists has not ended", async () => {
    // Act
    const ids = await shownGroupIds(AFTER_PILOT, [realtimeGroup("hssc"), COMMUTE], ...commuteTermVersions("jeongja"));

    // Assert
    expect(ids).toEqual(["hssc", "commute"]);
  });

  it("keeps a group while its services lie between two records", async () => {
    // Act
    const ids = await shownGroupIds(AFTER_PILOT, [COMMUTE], ...COMMUTE_LINES.flatMap((line) => commuteTermVersions(line, { nextStartsOn: "2027-03-02" })));

    // Assert
    expect(ids).toEqual(["commute"]);
  });

  it("keeps a group while a record still covers the date", async () => {
    // Act
    const ids = await shownGroupIds(IN_PILOT, [COMMUTE], ...COMMUTE_LINES.flatMap((line) => commuteTermVersions(line)));

    // Assert
    expect(ids).toEqual(["commute"]);
  });

  it("keeps a group while no subject has published, and a continuous group whose term has no record", async () => {
    // Arrange
    const campus = scheduleGroup("campus", ["campus-inja", "campus-jain"]);

    // Act
    const ids = await shownGroupIds(AFTER_PILOT, [campus, COMMUTE], ...campusTermVersions());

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

describe("UiBusGroupService.listNotPostedBusGroupIds", () => {
  const CAMPUS = scheduleGroup("campus", ["campus-inja", "campus-jain"]);
  // Thursday 10:00 KST, inside the 2026 second semester, whose campus timetable the fixtures hold.
  const IN_SEMESTER = new Date("2026-12-17T01:00:00.000Z");

  it("names a continuous group whose term has no record, whatever the weekday, and not a realtime or a fixed-term group", async () => {
    // Arrange
    const groups = [realtimeGroup("hssc"), CAMPUS, COMMUTE];
    const service = serviceOver(AFTER_PILOT, groups, [...campusTermVersions(), ...COMMUTE_LINES.flatMap((line) => commuteTermVersions(line))]);

    // Act
    const ids = await service.listNotPostedBusGroupIds(groups);

    // Assert
    expect(ids).toEqual(["campus"]);
  });

  it("names no group while the term has a record", async () => {
    // Arrange
    const service = serviceOver(IN_SEMESTER, [CAMPUS], campusTermVersions());

    // Act & Assert
    await expect(service.listNotPostedBusGroupIds([CAMPUS])).resolves.toEqual([]);
  });

  it("names no group while no subject has published", async () => {
    // Arrange
    const service = serviceOver(AFTER_PILOT, [CAMPUS], []);

    // Act & Assert
    await expect(service.listNotPostedBusGroupIds([CAMPUS])).resolves.toEqual([]);
  });
});
