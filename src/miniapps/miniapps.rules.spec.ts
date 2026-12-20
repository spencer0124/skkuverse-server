/** ADR 0013 D2. */
import { fixtureRegistry } from "../../__tests__/helpers/miniapps/registry-fixture";
import { MINIAPP_ID_BY_FIRST_PARTY_ORIGIN, WEB_ORIGIN } from "../infra/origins";
import { WEBVIEW_ORIGIN } from "../shared/webview-origin.constants";
import { toMiniAppRegistry } from "./miniapps.mapper";
import { createHash } from "node:crypto";
import { newSigningKey } from "../../__tests__/helpers/miniapps/signing-keys";
import { isIssuedSigningKey, isKnownMiniAppTarget, isServableStartUrl, isSingleEmoji, toMiniAppNotFound, toRegistryIssues } from "./miniapps.rules";
import { checkedRegistry } from "./miniapps.schema";

describe("isKnownMiniAppTarget", () => {
  const registry = toMiniAppRegistry(checkedRegistry.parse(fixtureRegistry()), 1, WEB_ORIGIN);

  it("accepts a target naming a registered mini app", () => {
    // Act & Assert
    expect(isKnownMiniAppTarget("eskara-2026/eskara/wristband", registry.detailsById)).toBe(true);
  });

  it("refuses a well-formed target naming nothing registered", () => {
    // Act & Assert
    expect(isKnownMiniAppTarget("no-such-app/x", registry.detailsById)).toBe(false);
  });
});

const SMALL_ORDER_KEYS = [
  ["the identity", "AQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"],
  ["the point of order 2", "7P_______________________________________38"],
  ["a point of order 4", "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"],
  ["the other point of order 4", "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAIA"],
  ["a point of order 8", "xxdqcD1N2E-6PAt2DRBnDyogU_osOczGTsf9d5KsA3o"],
  ["a second point of order 8", "xxdqcD1N2E-6PAt2DRBnDyogU_osOczGTsf9d5KsA_o"],
  ["a third point of order 8", "JuiVj8KyJ7BFw_SJ8u-Y8NXfrAXTxjM5sTgCiG1T_AU"],
  ["a fourth point of order 8", "JuiVj8KyJ7BFw_SJ8u-Y8NXfrAXTxjM5sTgCiG1T_IU"],
] as const;

const NON_CANONICAL_SMALL_ORDER_KEYS = [
  ["the identity with its sign bit set", "AQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAIA"],
  ["y = p + 1, the identity again", "7v_______________________________________38"],
  ["y = p + 1 with its sign bit set", "7v________________________________________8"],
  ["y = p, a point of order 4", "7f_______________________________________38"],
  ["y = p with its sign bit set", "7f________________________________________8"],
  ["the point of order 2 with its sign bit set", "7P________________________________________8"],
] as const;

const keyIdOf = (publicKey: string): string => createHash("sha256").update(Buffer.from(publicKey, "base64url")).digest("hex").slice(0, 16);

describe("isIssuedSigningKey", () => {
  it("accepts a key the key tool issued, with its key id", () => {
    // Arrange
    const { keyId, publicKey } = newSigningKey();

    // Act & Assert
    expect(isIssuedSigningKey({ keyId, publicKey })).toBe(true);
  });

  it.each(SMALL_ORDER_KEYS)("refuses %s, a small-order key, even under its own key id", (_label, publicKey) => {
    // Act & Assert
    expect(isIssuedSigningKey({ keyId: keyIdOf(publicKey), publicKey })).toBe(false);
  });

  it.each(NON_CANONICAL_SMALL_ORDER_KEYS)("refuses %s, a small-order key spelled another way", (_label, publicKey) => {
    // Act & Assert
    expect(isIssuedSigningKey({ keyId: keyIdOf(publicKey), publicKey })).toBe(false);
  });

  it("refuses a y of p or above even when the point it reduces to is not small-order", () => {
    // Arrange
    const raw = Buffer.alloc(32, 0xff);
    raw[0] = 0xef;
    raw[31] = 0x7f;
    const publicKey = raw.toString("base64url");

    // Act & Assert
    expect(isIssuedSigningKey({ keyId: keyIdOf(publicKey), publicKey })).toBe(false);
  });
});

describe("isSingleEmoji", () => {
  it.each([
    ["one pictograph", "🍢", true],
    ["a pictograph with a variation selector", "🌶️", true],
    ["a joined sequence", "👩‍🍳", true],
    ["two pictographs", "🍢🍗", false],
    ["a letter", "a", false],
    ["an empty string", "", false],
  ])("%s → %s", (_label, value, expected) => {
    // Act & Assert
    expect(isSingleEmoji(value)).toBe(expected);
  });
});

describe("isServableStartUrl", () => {
  it.each([
    ["a page on the web view", "https://webview.skkuverse.com/eskara", true],
    ["the web view's bare root", "https://webview.skkuverse.com/", false],
    ["a fragment route on the web view", "https://webview.skkuverse.com/#/eskara", false],
    ["a third party's bare root", "https://www.skkuw.com/", true],
    ["a third party's fragment", "https://example.com/#/section", true],
  ])("%s → %s", (_label, startUrl, expected) => {
    // Act & Assert
    expect(isServableStartUrl(startUrl)).toBe(expected);
  });
});

describe("toMiniAppNotFound", () => {
  it("is the 404 MINIAPP_NOT_FOUND naming the id", () => {
    // Act
    const error = toMiniAppNotFound("no-such-app");

    // Assert
    expect({ code: error.code, message: error.message, status: error.httpStatus }).toEqual({
      code: "MINIAPP_NOT_FOUND",
      message: "Unknown mini-app id: no-such-app",
      status: 404,
    });
  });
});

describe("toRegistryIssues", () => {
  const SITE = { owners: MINIAPP_ID_BY_FIRST_PARTY_ORIGIN, webviewOrigin: WEBVIEW_ORIGIN };

  function withStartUrls(startUrls: Readonly<Record<string, string>>) {
    const raw = fixtureRegistry();
    for (const [id, startUrl] of Object.entries(startUrls)) raw.details[id] = { ...raw.details[id], startUrl };
    return checkedRegistry.parse(raw);
  }

  const startingAt = (startUrls: Readonly<Record<string, string>>) => ({
    details: Object.fromEntries(Object.entries(startUrls).map(([id, startUrl]) => [id, { startUrl }])),
  });

  it("finds nothing in the fixture, whose four third-party start pages pass", () => {
    // Act & Assert
    expect(toRegistryIssues(checkedRegistry.parse(fixtureRegistry()), SITE)).toEqual([]);
  });

  it("refuses an owner the registry does not hold, at details", () => {
    // Arrange
    const raw = fixtureRegistry();
    delete raw.details.inja;
    raw.index.miniApps = raw.index.miniApps.filter((entry) => entry.id !== "inja");

    // Act
    const issues = toRegistryIssues(checkedRegistry.parse(raw), SITE);

    // Assert
    expect(issues).toEqual([{ path: ["details"], message: expect.stringMatching(/https:\/\/inja\.mini\.skkuverse\.com.*"inja"/) }]);
  });

  it("refuses an owner moved to another mini app, at both details' startUrl", () => {
    // Arrange
    const registryFile = withStartUrls({ mukja: "https://www.skkuw.com/mukja", playlist: "https://mukja.mini.skkuverse.com/" });

    // Act
    const paths = toRegistryIssues(registryFile, SITE).map((issue) => issue.path.join("."));

    // Assert
    expect(new Set(paths)).toEqual(new Set(["details.mukja.startUrl", "details.playlist.startUrl"]));
  });

  it("refuses a second mini app on an owned origin, at its startUrl, naming the owner", () => {
    // Arrange
    const registryFile = withStartUrls({ skkuw: "https://booth-box.mini.skkuverse.com/elsewhere" });

    // Act
    const issues = toRegistryIssues(registryFile, SITE);

    // Assert
    expect(issues).toEqual([{ path: ["details", "skkuw", "startUrl"], message: expect.stringContaining('"booth-box"') }]);
  });

  it.each([
    ["an unlisted mini-app host", "https://wave-run.mini.skkuverse.com/"],
    ["the apex host", "https://skkuverse.com/wave-run"],
    ["a listed host over plain http", "http://mukja.mini.skkuverse.com/"],
    ["an unlisted mini-app host written with a trailing dot", "https://wave.mini.skkuverse.com./"],
    ["the apex host written with a trailing dot", "https://skkuverse.com./"],
  ])("refuses a skkuverse.com start page on %s, at its startUrl", (_label, startUrl) => {
    // Act
    const issues = toRegistryIssues(startingAt({ "wave-run": startUrl }), { owners: {}, webviewOrigin: WEBVIEW_ORIGIN });

    // Assert
    expect(issues).toEqual([{ path: ["details", "wave-run", "startUrl"], message: expect.any(String) }]);
  });

  it("refuses a second mini app on an owned origin written with a trailing dot, at its startUrl, naming the owner", () => {
    // Arrange
    const registryFile = withStartUrls({ skkuw: "https://mukja.mini.skkuverse.com./x" });

    // Act
    const issues = toRegistryIssues(registryFile, SITE);

    // Assert
    expect(issues).toEqual([{ path: ["details", "skkuw", "startUrl"], message: expect.stringContaining('"mukja"') }]);
  });

  it.each([
    ["the web view", "https://webview.skkuverse.com/eskara"],
    ["a third party", "https://www.skkuw.com/"],
    ["a third party whose host only ends in the name", "https://notskkuverse.com/"],
  ])("passes a start page on %s", (_label, startUrl) => {
    // Act & Assert
    expect(toRegistryIssues(startingAt({ "wave-run": startUrl }), { owners: {}, webviewOrigin: WEBVIEW_ORIGIN })).toEqual([]);
  });

  describe("the owner check that toOwnerByOrigin ran at boot", () => {
    const OWNERS = { "https://a.test": "a" };

    it("passes when each owned origin is its owner's startUrl origin alone", () => {
      // Act & Assert
      expect(toRegistryIssues(startingAt({ a: "https://a.test/x", b: "https://b.test/" }), { owners: OWNERS, webviewOrigin: WEBVIEW_ORIGIN })).toEqual([]);
    });

    it("refuses two mini apps starting on one owned origin, at the one that does not own it", () => {
      // Act
      const issues = toRegistryIssues(startingAt({ a: "https://a.test/x", b: "https://a.test/y" }), { owners: OWNERS, webviewOrigin: WEBVIEW_ORIGIN });

      // Assert
      expect(issues.map((issue) => issue.path)).toEqual([["details", "b", "startUrl"]]);
    });

    it("refuses an owned origin no mini app starts on, at the owner's startUrl", () => {
      // Act
      const issues = toRegistryIssues(startingAt({ a: "https://b.test/" }), { owners: OWNERS, webviewOrigin: WEBVIEW_ORIGIN });

      // Assert
      expect(issues.map((issue) => issue.path)).toEqual([["details", "a", "startUrl"]]);
    });
  });
});
