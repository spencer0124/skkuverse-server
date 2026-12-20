// docs/decisions/0014-jongro-realtime-from-topis.md
import {
  isIdlingAtOrigin,
  isNoResultHeaderCd,
  isStationary,
  isUsableHeaderCd,
  toArrivalsKey,
  toAtStopSince,
  toBusType,
  toDwell,
  toObservedAt,
  toPositionsKey,
  toServiceHours,
  toTopisDecimal,
  toTopisInteger,
} from "./bus-realtime-jongro.rules";
import { JONGRO_ROUTES } from "../../bus.constants";

const jongroRoutes = JONGRO_ROUTES;

const NOW = new Date("2026-10-20T01:00:00Z");
const route07 = jongroRoutes.find((r) => r.code === "07")!;
const minutesBefore = (minutes: number): string => new Date(NOW.getTime() - minutes * 60_000).toISOString();

describe("isUsableHeaderCd", () => {
  it.each([
    [undefined, true],
    ["0", true],
    ["4", true],
    ["7", false],
    ["8", false],
  ])("%s → %s", (headerCd, expected) => {
    // Act & Assert
    expect(isUsableHeaderCd(headerCd)).toBe(expected);
  });
});

describe("isNoResultHeaderCd", () => {
  it.each([
    [undefined, false],
    ["0", false],
    ["4", true],
    ["7", false],
  ])("%s → %s", (headerCd, expected) => {
    // Act & Assert
    expect(isNoResultHeaderCd(headerCd)).toBe(expected);
  });
});

describe("toTopisInteger", () => {
  it.each([
    ["228", 228],
    ["0", 0],
    [" 7 ", 7],
    ["-3", -3],
    ["", null],
    [" ", null],
    ["12.5", null],
    ["2분", null],
    [null, null],
    [undefined, null],
  ])("%j → %j", (text, expected) => {
    // Act & Assert
    expect(toTopisInteger(text)).toBe(expected);
  });
});

describe("toDwell", () => {
  it("starts a dwell at a stop no bus held", () => {
    // Act & Assert
    expect(toDwell(undefined, NOW)).toEqual({ firstSeenAt: NOW.toISOString(), dwellSeconds: 0 });
  });

  it.each([
    [9, { firstSeenAt: minutesBefore(9), dwellSeconds: 540 }],
    [10, { firstSeenAt: minutesBefore(10), dwellSeconds: 600 }],
    [11, { firstSeenAt: NOW.toISOString(), dwellSeconds: 0 }],
  ])("a stop held %i minutes → %j", (minutes, expected) => {
    // Act & Assert
    expect(toDwell(minutesBefore(minutes), NOW)).toEqual(expected);
  });
});

describe("toArrivalsKey, built in one place from the route's two-digit code, never from its id", () => {
  it("keys a route's arrivals by its code", () => {
    // Act & Assert
    expect(toArrivalsKey(route07.code)).toBe("jongro_stations_07");
  });
});

describe("toPositionsKey", () => {
  it("keys a route's positions by its code", () => {
    // Act & Assert
    expect(toPositionsKey(route07.code)).toBe("jongro_locations_07");
  });
});

describe("toTopisDecimal", () => {
  it.each([
    ["0.043", 0.043],
    ["0", 0],
    [" 0.259 ", 0.259],
    ["12", 12],
    ["", null],
    ["0.04km", null],
    ["-0.1", null],
    [null, null],
    [undefined, null],
  ])("%j → %j", (text, expected) => {
    // Act & Assert
    expect(toTopisDecimal(text)).toBe(expected);
  });
});

describe("toObservedAt", () => {
  it.each([
    ["20261017191140", "2026-10-17T19:11:40+09:00"],
    ["20261019013000", "2026-10-19T01:30:00+09:00"],
    [" 20261017191140 ", "2026-10-17T19:11:40+09:00"],
    ["2026101719114", null],
    ["2026-10-17 19:11:40", null],
    ["", null],
    [null, null],
    [undefined, null],
  ])("%j → %j", (dataTm, expected) => {
    // Act & Assert
    expect(toObservedAt(dataTm)).toBe(expected);
  });

  it("names the KST instant, not the UTC wall clock", () => {
    // Act
    const observedAt = toObservedAt("20261020013000")!;

    // Assert
    expect(new Date(observedAt).toISOString()).toBe("2026-10-19T16:30:00.000Z");
    expect(new Date(observedAt).toISOString()).not.toBe("2026-10-20T01:30:00.000Z");
  });
});

describe("isStationary, judged from two observations because an idling bus reports stopFlag 0", () => {
  const observation = { sectOrd: 1, sectDist: 0.043, observedAt: "2026-10-17T19:11:40+09:00", isStationary: false };
  const LATER = "2026-10-17T19:11:58+09:00";

  it("is false for a vehicle not observed before, as after a poller restart", () => {
    // Act & Assert
    expect(isStationary(undefined, { sectOrd: 1, sectDist: 0.043, observedAt: LATER })).toBe(false);
  });

  it.each([
    [0.043, true],
    [0.052, true],
    [0.053, false],
    [0.054, false],
    [0.033, false],
    [0.034, true],
  ])("a later observation at sectDist %d → %s", (sectDist, expected) => {
    // Act & Assert
    expect(isStationary(observation, { sectOrd: 1, sectDist, observedAt: LATER })).toBe(expected);
  });

  it("is false when the bus is in another section, however near", () => {
    // Act & Assert
    expect(isStationary(observation, { sectOrd: 2, sectDist: 0.043, observedAt: LATER })).toBe(false);
  });

  it.each([true, false])("keeps the previous answer (%s) when TOPIS repeats the same observation", (previous) => {
    // Act & Assert
    expect(isStationary({ ...observation, isStationary: previous }, { sectOrd: 1, sectDist: 0.09, observedAt: observation.observedAt })).toBe(previous);
  });

  it("keeps the previous answer when the observation time goes back", () => {
    // Act & Assert
    expect(isStationary({ ...observation, isStationary: true }, { sectOrd: 1, sectDist: 0.09, observedAt: "2026-10-17T19:11:00+09:00" })).toBe(true);
  });
});

describe("isIdlingAtOrigin, where TOPIS stops advancing dataTm and lastStTm is 0 only at sectOrd 1", () => {
  const previous = { sectOrd: 1, sectDist: 0.044, observedAt: "2026-10-18T11:55:13+09:00", isStationary: false };
  const atOrigin = { sectOrd: 1, sectDist: 0.044, isAtStop: false, lastStTm: 0 };

  it.each([
    ["at the origin with lastStTm 0 and stopFlag 0", true, atOrigin],
    ["at a stop", false, { ...atOrigin, isAtStop: true }],
    ["with lastStTm 1863", false, { ...atOrigin, lastStTm: 1863 }],
    ["with no lastStTm", false, { ...atOrigin, lastStTm: undefined }],
    ["in section 2 with lastStTm 0", false, { ...atOrigin, sectOrd: 2 }],
  ])("a first observation %s → %s, as after a poller restart", (_title, expected, current) => {
    // Act & Assert
    expect(isIdlingAtOrigin(undefined, current)).toBe(expected);
  });

  it.each([
    [0.044, true],
    [0.053, true],
    [0.054, false],
    [0.056, false],
    [0.035, true],
    [0.034, false],
  ])("after an observation at sectDist 0.044, at sectDist %d → %s", (sectDist, expected) => {
    // Act & Assert
    expect(isIdlingAtOrigin(previous, { ...atOrigin, sectDist })).toBe(expected);
  });

  it("holds at a stop once the vehicle was observed before", () => {
    // Act & Assert
    expect(isIdlingAtOrigin(previous, { ...atOrigin, isAtStop: true })).toBe(true);
  });

  it("is false when the previous observation was in another section", () => {
    // Act & Assert
    expect(isIdlingAtOrigin({ ...previous, sectOrd: 27 }, atOrigin)).toBe(false);
  });

  it.each([
    ["lastStTm 1863", { ...atOrigin, lastStTm: 1863 }],
    ["no lastStTm", { ...atOrigin, lastStTm: undefined }],
    ["section 2", { ...atOrigin, sectOrd: 2 }],
  ])("is false with %s, however still", (_title, current) => {
    // Act & Assert
    expect(isIdlingAtOrigin({ ...previous, sectOrd: current.sectOrd }, current)).toBe(false);
  });
});

describe("toAtStopSince, which counts the dwell from the first observation at the stop", () => {
  const atStop = { sectOrd: 20, isAtStop: true, observedAt: "2026-10-18T18:09:20+09:00" };
  const previous = { sectOrd: 20, sectDist: 0, observedAt: "2026-10-18T18:08:59+09:00", isStationary: false, atStopSince: "2026-10-18T18:08:59+09:00" };

  it.each([
    ["no previous observation, as after a restart", "2026-10-18T18:09:20+09:00", undefined, atStop],
    ["at the same stop since an earlier observation", "2026-10-18T18:08:59+09:00", previous, atStop],
    ["moving at the previous observation", "2026-10-18T18:09:20+09:00", { ...previous, atStopSince: undefined }, atStop],
    ["at the previous stop before", "2026-10-18T18:09:20+09:00", { ...previous, sectOrd: 19 }, atStop],
    ["not at a stop now", undefined, previous, { ...atStop, isAtStop: false }],
  ])("%s → %s", (_case, expected, before, current) => {
    // Act & Assert
    expect(toAtStopSince(before, current)).toBe(expected);
  });
});

describe("toBusType", () => {
  it.each([
    ["0", "general"],
    ["1", "lowFloor"],
    ["2", "articulated"],
    [" 1 ", "lowFloor"],
    ["3", null],
    ["01", null],
    ["-1", null],
    ["", null],
    [" ", null],
    ["Y", null],
    [null, null],
    [undefined, null],
  ])("%j → %j", (text, expected) => {
    // Act & Assert
    expect(toBusType(text)).toBe(expected);
  });
});

describe("toServiceHours", () => {
  it.each([
    ["no headway", "0", {}],
    ["a one-minute headway", "1", { term: 1 }],
    ["a ten-minute headway", "10", { term: 10 }],
    ["a blank headway", "", {}],
  ])("keeps %s only when it is at least one minute", (_case, term, expected) => {
    // Act & Assert
    expect(toServiceHours({ term })).toEqual(expected);
  });

  it("keeps 14-digit first and last runs at +09:00 and leaves out TOPIS's ten-digit 2026102500", () => {
    // Act & Assert
    expect(toServiceHours({ firstTm: "20261025055200", lastTm: "20261026002300" })).toEqual({ firstTm: "2026-10-25T05:52:00+09:00", lastTm: "2026-10-26T00:23:00+09:00" });
    expect(toServiceHours({ firstTm: "2026102500", lastTm: "2026102500" })).toEqual({});
  });
});
