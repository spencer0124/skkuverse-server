const { isLive, parseArgs, toOpenedActivation } = require("../../../scripts/eventmap-window");

import { liveActivation } from "../../../src/map/map.schema";

const NOW = new Date("2026-08-27T06:00:00Z");
const at = (minutes: number): Date => new Date(NOW.getTime() + minutes * 60_000);

describe("eventmap-window — parseArgs", () => {
  it("defaults to a 15-minute window rather than an open-ended one", () => {
    // Act & Assert
    expect(parseArgs(["open"])).toEqual({
      command: "open",
      layerSetId: "eskara-2026",
      minutes: 15,
      prod: false,
      noExpiry: false,
      minutesGiven: false,
    });
  });

  it("defaults to dev and requires --prod to name production", () => {
    // Act & Assert
    expect(parseArgs(["open"]).prod).toBe(false);
    expect(parseArgs(["open", "--prod"]).prod).toBe(true);
    expect(parseArgs(["close", "--prod"]).prod).toBe(true);
  });

  it("accepts a plain whole number of minutes", () => {
    // Act & Assert
    expect(parseArgs(["open", "--minutes", "10"]).minutes).toBe(10);
    expect(parseArgs(["open", "--minutes", "1"]).minutes).toBe(1);
    expect(parseArgs(["open", "--minutes", "2880"]).minutes).toBe(2880);
  });

  it("rejects everything Number() would silently accept", () => {
    // Act & Assert
    for (const value of ["1e2", "0", "01", "1.5", "-5", "", "abc", " 10", "Infinity"]) {
      expect(() => parseArgs(["open", "--minutes", value])).toThrow(
        /--minutes must be a positive whole number/,
      );
    }
  });

  it("refuses --no-expiry together with --minutes", () => {
    // Act & Assert
    expect(() => parseArgs(["open", "--no-expiry", "--minutes", "30"])).toThrow(
      /contradict each other/,
    );
  });

  it("refuses --no-expiry on anything but open", () => {
    // Act & Assert
    for (const command of ["close", "status"]) {
      expect(() => parseArgs([command, "--no-expiry"])).toThrow(
        /--no-expiry only applies to open/,
      );
    }
  });

  it("requires exactly one command", () => {
    // Act & Assert
    expect(() => parseArgs([])).toThrow(/expected one of \[status, open, close\]/);
    expect(() => parseArgs(["open", "close"])).toThrow(/two commands given/);
    expect(() => parseArgs(["enable"])).toThrow(/unknown argument: enable/);
  });

  it("takes a layer set id", () => {
    // Act & Assert
    expect(parseArgs(["status", "--layer-set-id", "other-2027"]).layerSetId).toBe(
      "other-2027",
    );
  });
});

describe("eventmap-window — isLive agrees with findActiveActivation", () => {
  const cases: Array<[string, Record<string, unknown> | null, boolean]> = [
    ["disabled inside its window", { enabled: false, activeFrom: at(-10), activeUntil: at(10) }, false],
    ["enabled inside its window", { enabled: true, activeFrom: at(-10), activeUntil: at(10) }, true],
    ["enabled but not started", { enabled: true, activeFrom: at(5), activeUntil: at(10) }, false],
    ["enabled but expired", { enabled: true, activeFrom: at(-20), activeUntil: at(-1) }, false],
    ["open-ended both ends", { enabled: true, activeFrom: null, activeUntil: null }, true],
    ["no document at all", null, false],
  ];

  it.each(cases)("%s", (_name, doc, expected) => {
    // Act & Assert
    expect(isLive(doc, NOW)).toBe(expected);
  });

  it("treats activeUntil exactly at now as closed", () => {
    // Act & Assert
    expect(isLive({ enabled: true, activeFrom: at(-20), activeUntil: NOW }, NOW)).toBe(false);
  });

  it("treats activeFrom exactly at now as open", () => {
    // Act & Assert
    expect(isLive({ enabled: true, activeFrom: NOW, activeUntil: at(10) }, NOW)).toBe(true);
  });
});

describe("eventmap-window — the activation `open` writes", () => {
  it.each([
    ["a 15-minute window", ["open"], at(15)],
    ["no expiry", ["open", "--no-expiry"], null],
  ])("parses through the server's liveActivation with %s", (_case, argv, activeUntil) => {
    // Arrange
    const written = { _id: "eskara-2026", ...toOpenedActivation(parseArgs(argv), NOW) };

    // Act & Assert
    expect(liveActivation.parse(written)).toEqual({ _id: "eskara-2026", activeUntil });
    expect(isLive(written, NOW)).toBe(true);
  });
});

