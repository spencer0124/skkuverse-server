/**
 * The rules of the bus groups both transit flows show: a group shows always, or from the first to the last day of its
 * date range, both whole days in KST. The instants below fall on different dates in UTC and KST, so a check in the
 * host's zone fails them. A first-day time that does not parse throws rather than hiding the group. A group that lists
 * services has ended, and leaves the list, once every one of them has (ADR 0015, D9); a realtime group lists none. A group
 * is marked not posted when it lists services and every one of them shows a term the school has not posted.
 */
import type { BusGroup } from "../../bus/config/bus-config.wire";
import { isBusGroupVisible, toBusGroupServiceIds, toNotPostedBusGroupIds, withoutEndedBusGroups } from "./ui-bus-group.rules";

const pilot = { type: "dateRange", from: "2026-10-20", until: "2026-12-18" } as const;

describe("isBusGroupVisible", () => {
  it("shows an always-visible group at any time", () => {
    // Act & Assert
    expect(isBusGroupVisible({ type: "always" }, new Date("2000-01-01T00:00:00Z"))).toBe(true);
  });

  it.each([
    ["2026-10-19T14:59:59.999Z", false],
    ["2026-10-19T15:00:00.000Z", true],
    ["2026-12-18T14:59:59.999Z", true],
    ["2026-12-18T15:00:00.000Z", false],
  ])("at %s (the KST date edge) answers %p", (iso, expected) => {
    // Act & Assert
    expect(isBusGroupVisible(pilot, new Date(iso))).toBe(expected);
  });

  it.each([
    ["2026-10-12T02:54:59.999Z", false],
    ["2026-10-12T02:55:00.000Z", true],
  ])("with a first-day time, at %s (11:55 KST) answers %p", (iso, expected) => {
    // Arrange
    const fromNoon = { type: "dateRange", from: "2026-10-12", fromTime: "11:55", until: "2026-12-18" } as const;

    // Act & Assert
    expect(isBusGroupVisible(fromNoon, new Date(iso))).toBe(expected);
  });

  it.each(["24:00", "11:5", "noon"])("throws on a first-day time of %p instead of hiding the card", (fromTime) => {
    // Arrange
    const broken = { type: "dateRange", from: "2026-10-12", fromTime, until: "2026-12-18" } as const;

    // Act & Assert
    expect(() => isBusGroupVisible(broken, new Date("2026-10-20T00:00:00Z"))).toThrow(/fromTime/);
  });
});

/** A group whose screen lists `serviceIds`, none for a realtime screen (`null`). */
function groupListing(id: string, serviceIds: readonly string[] | null): Pick<BusGroup, "id" | "screen"> {
  const screen = serviceIds === null ? { stations: [] } : { services: serviceIds.map((serviceId) => ({ serviceId, label: serviceId, endpoint: `/bus/schedule/data/${serviceId}/smart` })) };
  return { id, screen } as unknown as Pick<BusGroup, "id" | "screen">;
}

const CAMPUS = groupListing("campus", ["campus-inja", "campus-jain"]);
const COMMUTE = groupListing("commute", ["commute-jeongja", "commute-jamsil"]);
const HSSC = groupListing("hssc", null);

describe("toBusGroupServiceIds", () => {
  it("lists the services of each schedule group in order, and none for a realtime group", () => {
    // Act & Assert
    expect(toBusGroupServiceIds([HSSC, CAMPUS, COMMUTE])).toEqual(["campus-inja", "campus-jain", "commute-jeongja", "commute-jamsil"]);
  });
});

describe("withoutEndedBusGroups", () => {
  it.each<[string, string[], string[]]>([
    ["no service has ended", [], ["hssc", "campus", "commute"]],
    ["one of a group's services has ended", ["commute-jeongja"], ["hssc", "campus", "commute"]],
    ["every service of a group has ended", ["commute-jeongja", "commute-jamsil"], ["hssc", "campus"]],
    ["every service of every schedule group has ended", ["campus-inja", "campus-jain", "commute-jeongja", "commute-jamsil"], ["hssc"]],
    ["a service no group lists has ended", ["fasttrack-inja"], ["hssc", "campus", "commute"]],
  ])("keeps the groups in order when %s", (_case, ended, kept) => {
    // Act
    const groups = withoutEndedBusGroups([HSSC, CAMPUS, COMMUTE], new Set(ended));

    // Assert
    expect(groups.map((group) => group.id)).toEqual(kept);
  });

  it("never drops a realtime group, which lists no service to have ended", () => {
    // Act & Assert
    expect(withoutEndedBusGroups([HSSC], new Set(["campus-inja"]))).toEqual([HSSC]);
  });
});

describe("toNotPostedBusGroupIds", () => {
  it.each<[string, string[], string[]]>([
    ["no service is not posted", [], []],
    ["one of a group's services is not posted", ["campus-inja"], []],
    ["every service of a group is not posted", ["campus-inja", "campus-jain"], ["campus"]],
    ["a service no group lists is not posted", ["fasttrack-inja"], []],
    ["every service of every schedule group is not posted", ["campus-inja", "campus-jain", "commute-jeongja", "commute-jamsil"], ["campus", "commute"]],
  ])("names the groups in order when %s", (_case, notPosted, marked) => {
    // Act
    const ids = toNotPostedBusGroupIds([HSSC, CAMPUS, COMMUTE], new Set(notPosted));

    // Assert
    expect(ids).toEqual(marked);
  });

  it("never marks a realtime group, which lists no service to be not posted", () => {
    // Act & Assert
    expect(toNotPostedBusGroupIds([HSSC], new Set(["campus-inja"]))).toEqual([]);
  });
});
