/**
 * UiTransitListService over a fake BusConfigService and a fixed Clock: the
 * request's language picks the groups, the Clock's instant decides which
 * date-range groups show (whole KST days, opened later on the first day by
 * `fromTime`), and each shown group becomes its card in the order given.
 * Several instants fall on different dates in UTC and KST. A group whose every service has ended (ADR 0015, D9) is
 * left out, as in the transit tab, and one service not ended keeps it.
 * Each call is
 * counted by a deprecation warn line, at most one an hour on the Clock, which
 * carries how many calls it held back.
 */

jest.mock("../../infra/logger", () => ({
  warn: jest.fn(),
  info: jest.fn(),
  error: jest.fn(),
  debug: jest.fn(),
  child: jest.fn().mockReturnThis(),
}));

import { storedBusScheduleEndedService } from "../../../__tests__/helpers/bus/bus-schedule-ended";
import { storedBusScheduleNotPostedService } from "../../../__tests__/helpers/bus/bus-schedule-not-posted";
import { commuteTermVersions } from "../../../__tests__/helpers/bus/shuttle-facts";
import { FakeBusConfigService } from "../../../__tests__/helpers/fakes/bus/bus-config.service.fake";
import { asReal } from "../../../__tests__/helpers/fakes/public-of";
import type { BusConfigService } from "../../bus/config/bus-config.service";
import type { BusGroupVisibility } from "../../bus/config/bus-config.types";
import type { BusGroup } from "../../bus/config/bus-config.wire";
import type { Clock } from "../../infra/clock";
import { UiBusGroupService } from "../bus-group/ui-bus-group.service";
import { UiTransitListService } from "./ui-transit-list.service";

const logger = require("../../infra/logger");

function busGroup(id: string, visibility: BusGroupVisibility, label = id): BusGroup {
  return {
    id,
    screenType: "realtime",
    label,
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

/** A schedule group listing `serviceIds`, with the realtime group's card. */
function scheduleGroup(id: string, serviceIds: readonly string[], visibility: BusGroupVisibility): BusGroup {
  const services = serviceIds.map((serviceId) => ({ serviceId, label: serviceId, endpoint: `/bus/schedule/data/${serviceId}/smart` }));
  return { ...busGroup(id, visibility), screenType: "schedule", screen: { defaultServiceId: serviceIds[0]!, services, heroCard: null, routeBadges: [], features: [] } };
}

const ALWAYS = busGroup("hssc", { type: "always" });
const PILOT = busGroup("pilot", { type: "dateRange", from: "2026-10-20", until: "2026-12-18" });
const FROM_NOON = busGroup("commute", { type: "dateRange", from: "2026-10-12", fromTime: "11:55", until: "2026-12-18" });

let busConfig: FakeBusConfigService;

const listOver = (clock: Clock, ...termVersions: Array<Record<string, any>>): UiTransitListService =>
  new UiTransitListService(
    new UiBusGroupService(asReal<BusConfigService>(busConfig), storedBusScheduleEndedService(clock, ...termVersions), storedBusScheduleNotPostedService(clock, ...termVersions), clock),
    clock,
  );

function serviceAt(iso: string): UiTransitListService {
  return listOver({ now: () => new Date(iso) });
}

beforeEach(() => {
  busConfig = new FakeBusConfigService();
  busConfig.busGroupsByLang.set("ko", [ALWAYS, PILOT, FROM_NOON]);
});

describe("UiTransitListService.listBusGroupCards with ended shuttle services", () => {
  const COMMUTE_LINES = ["jeongja", "jamsil"] as const;
  // WHY: Monday 10:00 KST, after the commute pilot's last day (2026-12-18).
  const AFTER_PILOT = "2026-12-21T01:00:00.000Z";
  const COMMUTE = scheduleGroup("commute", COMMUTE_LINES.map((line) => `commute-${line}`), { type: "always" });

  async function groupIdsAfterPilot(...termVersions: Array<Record<string, any>>): Promise<string[]> {
    busConfig.busGroupsByLang.set("ko", [ALWAYS, COMMUTE]);
    const cards = await listOver({ now: () => new Date(AFTER_PILOT) }, ...termVersions).listBusGroupCards("ko");
    return cards.map((card) => card.groupId);
  }

  it("leaves out a group once every service it lists has ended, and keeps a realtime group", async () => {
    // Act
    const groupIds = await groupIdsAfterPilot(...COMMUTE_LINES.flatMap((line) => commuteTermVersions(line)));

    // Assert
    expect(groupIds).toEqual(["hssc"]);
  });

  it("keeps a group while one service it lists has not ended", async () => {
    // Act
    const groupIds = await groupIdsAfterPilot(...commuteTermVersions("jeongja"));

    // Assert
    expect(groupIds).toEqual(["hssc", "commute"]);
  });
});

describe("UiTransitListService.listBusGroupCards", () => {
  it.each([
    ["2026-10-12T02:54:59.999Z", ["hssc"]],
    ["2026-10-12T02:55:00.000Z", ["hssc", "commute"]],
    ["2026-10-12T02:55:00.001Z", ["hssc", "commute"]],
  ])("at %s, around 11:55 KST on the first day of a fromTime range, lists %p", async (iso, groupIds) => {
    // Act
    const cards = await serviceAt(iso).listBusGroupCards("ko");

    // Assert
    expect(cards.map((card) => card.groupId)).toEqual(groupIds);
  });

  it.each([
    ["2026-10-19T14:59:59.999Z", ["hssc", "commute"]],
    ["2026-10-19T15:00:00.000Z", ["hssc", "pilot", "commute"]],
    ["2026-10-19T16:30:00.000Z", ["hssc", "pilot", "commute"]],
    ["2026-12-18T14:59:59.999Z", ["hssc", "pilot", "commute"]],
    ["2026-12-18T15:00:00.000Z", ["hssc"]],
  ])("at %s, around the KST date edges of the ranges, lists %p", async (iso, groupIds) => {
    // Act
    const cards = await serviceAt(iso).listBusGroupCards("ko");

    // Assert
    expect(cards.map((card) => card.groupId)).toEqual(groupIds);
  });

  it("shows a range on its KST first day while the UTC date is still the day before", async () => {
    // Arrange
    // 01:30 KST on the 20th is 16:30 UTC on the 19th: a check in UTC would still hide the pilot.
    const service = serviceAt("2026-10-19T16:30:00Z");

    // Act
    const groupIds = (await service.listBusGroupCards("ko")).map((card) => card.groupId);

    // Assert
    expect(groupIds).toContain("pilot");
    expect((await serviceAt("2026-10-19T14:59:59.999Z").listBusGroupCards("ko")).map((card) => card.groupId)).not.toContain(
      "pilot",
    );
  });

  it("maps each shown group of the request's language to its card", async () => {
    // Arrange
    busConfig.busGroupsByLang.set("en", [busGroup("hssc", { type: "always" }, "HSSC Shuttle")]);

    // Act
    const cards = await serviceAt("2026-10-20T00:00:00Z").listBusGroupCards("en");

    // Assert
    expect(cards).toEqual([
      {
        groupId: "hssc",
        card: { label: "HSSC Shuttle", themeColor: "003626", iconType: "shuttle", busTypeText: "성대", subtitle: null },
        action: { route: "/bus/realtime", groupId: "hssc" },
      },
    ]);
  });
});

describe("UiTransitListService.listBusGroupCards, counted as a deprecated route", () => {
  const legacyLines = (): unknown[][] =>
    logger.warn.mock.calls.filter(([fields]: [{ event?: string }]) => fields.event === "ui.transit_list.legacy_called");

  beforeEach(() => {
    logger.warn.mockClear();
  });

  it("logs one warn line for two calls within an hour, then the next with the count it held back", async () => {
    // Arrange
    let nowIso = "2026-10-20T00:00:00.000Z";
    const service = listOver({ now: () => new Date(nowIso) });

    // Act
    await service.listBusGroupCards("ko");
    nowIso = "2026-10-20T00:59:59.999Z";
    await service.listBusGroupCards("ko");
    const linesWithinTheHour = legacyLines().length;
    nowIso = "2026-10-20T01:00:00.000Z";
    await service.listBusGroupCards("ko");

    // Assert
    expect(linesWithinTheHour).toBe(1);
    expect(legacyLines()).toEqual([
      [{ event: "ui.transit_list.legacy_called", suppressed: 0 }, expect.any(String)],
      [{ event: "ui.transit_list.legacy_called", suppressed: 1 }, expect.any(String)],
    ]);
  });
});
