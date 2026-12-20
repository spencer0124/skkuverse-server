// docs/decisions/0013-runtime-data-in-mongodb.md (D2)

import { fixtureLayerSet } from "../../../__tests__/helpers/map/layer-sets-fixture";
import { BASE_LAYERS } from "../map.constants";
import { BASE_CHIPS } from "./map-layer-set.constants";
import type { LayerSpec } from "../map.types";
import { assertValidChipSpecs, assertValidLinkChips, crossReferenceIssue, optionIssues, validateChipSpecs } from "./map-layer-set.rules";
import type { LayerSet } from "./map-layer-set.schema";

const CONFIG: LayerSet = fixtureLayerSet();

const day = (id: string, from: string, until: string): { id: string; from: string; until: string } => ({ id, from, until });

describe("optionIssues", () => {
  it("passes back-to-back days", () => {
    // Arrange
    const days = [day("d1", "2026-10-01T06:00:00+09:00", "2026-10-02T06:00:00+09:00"), day("d2", "2026-10-02T06:00:00+09:00", "2026-10-03T06:00:00+09:00")];

    // Act & Assert
    expect(optionIssues("hours", days)).toEqual([]);
  });

  it("reports days that overlap by one minute", () => {
    // Arrange
    const days = [day("d2", "2026-10-02T05:59:00+09:00", "2026-10-03T06:00:00+09:00"), day("d1", "2026-10-01T06:00:00+09:00", "2026-10-02T06:00:00+09:00")];

    // Act & Assert
    expect(optionIssues("hours", days)).toEqual([[["options"], '"d1" and "d2" overlap']]);
  });

  it.each([
    ["2026-10-01T06:00:00+09:00", "2026-10-01T06:01:00+09:00", []],
    ["2026-10-01T06:00:00+09:00", "2026-10-01T06:00:00+09:00", [[["options", 0, "from"], "must be before until"]]],
  ])("checks from %s against until %s", (from, until, expected) => {
    // Act & Assert
    expect(optionIssues("hours", [day("d1", from, until)])).toEqual(expected);
  });

  it.each([
    [undefined, "must be a non-empty string"],
    ["2026-10-01T06:00:00", "must carry an explicit offset (e.g. +09:00)"],
    ["2026-13-01T06:00:00+09:00", '"2026-13-01T06:00:00+09:00" is not an ISO instant'],
  ])("names the bad bound %p", (from, message) => {
    // Act & Assert
    expect(optionIssues("hours", [{ id: "d1", from, until: "2026-10-02T06:00:00+09:00" }])).toEqual([
      [["options", 0, "from"], message],
    ]);
  });

  it("refuses a window on a tag option and passes a bare one", () => {
    // Act & Assert
    expect(optionIssues("tag", [{ id: "council" }, { id: "club", until: "2026-10-02T06:00:00+09:00" }])).toEqual([
      [["options", 1], "is a tag option and must not carry from/until"],
    ]);
    expect(optionIssues("tag", [{ id: "council" }])).toEqual([]);
  });
});

describe("crossReferenceIssue", () => {
  it("finds nothing in revision 1 of the stored layer sets", () => {
    // Act & Assert
    expect(crossReferenceIssue(CONFIG)).toBeNull();
  });

  it("reports a layer the category table names but the config lacks, at its category", () => {
    // Arrange
    const byCategory = { ...CONFIG.itemDefaults.byCategory, bar: { ...CONFIG.itemDefaults.fallback, layerId: "nope" } };

    // Act & Assert
    expect(crossReferenceIssue({ ...CONFIG, itemDefaults: { ...CONFIG.itemDefaults, byCategory } })).toBe(
      'config.itemDefaults.byCategory["bar"].layerId "nope" is not in config.layers',
    );
  });

  it("reports the first problem in check order: layers before facets", () => {
    // Arrange
    const broken = { ...CONFIG, layers: [], facets: [...CONFIG.facets, ...CONFIG.facets] };

    // Act & Assert
    expect(crossReferenceIssue(broken)).toBe("config.layers must not be empty");
  });

  it("reports a list facet the config does not define", () => {
    // Arrange
    const chips = CONFIG.chips.map((c, i) => (i === 0 && c.list ? { ...c, list: { ...c.list, facetIds: ["day", "price"] } } : c));

    // Act & Assert
    expect(crossReferenceIssue({ ...CONFIG, chips })).toBe('config.chips[0].list.facetIds[1] "price" is not in config.facets');
  });
});

const festivalLayer = (id: string): LayerSpec => ({
  id,
  label: { ko: id },
  defaultVisibleWhen: { kind: "always" },
  userConfigurable: true,
  endpoint: "/map/overlays/event",
  chipGroupId: "eskara-2026",
});

const CATALOGUE: readonly LayerSpec[] = [...BASE_LAYERS, festivalLayer("eskara26_booth"), festivalLayer("eskara26_bar")];

const asSpecs = (specs: unknown): Parameters<typeof validateChipSpecs>[0] => specs as Parameters<typeof validateChipSpecs>[0];

describe("validateChipSpecs — every rule, reported together", () => {
  const focusSpec = (layerIds: readonly string[], id = "test_chip"): unknown => ({
    id,
    emoji: "\u{1F3AF}",
    label: { ko: "테스트" },
    action: {
      kind: "focus",
      camera: { lat: 37.29, lng: 126.97, zoom: 17, tilt: 0, bearing: 0, durationMs: 500 },
      layerIds,
    },
  });

  it("rejects a layer id that is not a layer", () => {
    // Act
    const errors = validateChipSpecs(asSpecs([focusSpec(["eskara26_ghost"])]), CATALOGUE);

    // Assert
    expect(errors).toEqual([expect.stringMatching(/eskara26_ghost.*is not a layer/)]);
  });

  it("rejects a layer no chip may reach", () => {
    // Act
    const errors = validateChipSpecs(asSpecs([focusSpec(["building_numbers"])]), CATALOGUE);

    // Assert
    expect(errors).toEqual([expect.stringMatching(/building_numbers.*chipGroupId null/)]);
  });

  it("rejects layer ids straddling two chip groups", () => {
    // Act
    const errors = validateChipSpecs(
      asSpecs([focusSpec(["eskara26_booth", "building_labels"])]),
      CATALOGUE,
    );

    // Assert
    expect(errors.length).toBeGreaterThan(0);
  });

  it("rejects a webview URL that does not land on our origin", () => {
    // Act
    const errors = validateChipSpecs(
      asSpecs([
        { id: "evil", emoji: "\u{1F6A9}", label: { ko: "x" }, action: { kind: "webview", url: "https://evil.com/x" } },
      ]),
      CATALOGUE,
    );

    // Assert
    expect(errors).toEqual([expect.stringMatching(/evil\.com/)]);
  });

  it("rejects a webview URL whose fragment never reaches the origin", () => {
    // Act
    const errors = validateChipSpecs(
      asSpecs([
        { id: "fragment", emoji: "\u{1F6A9}", label: { ko: "x" }, action: { kind: "webview", url: "/eskara#/entry" } },
      ]),
      CATALOGUE,
    );

    // Assert
    expect(errors).toEqual([expect.stringMatching(/eskara/)]);
  });

  it("rejects a duplicate chip id", () => {
    // Act
    const errors = validateChipSpecs(
      asSpecs([focusSpec(["eskara26_booth"]), focusSpec(["eskara26_bar"])]),
      CATALOGUE,
    );

    // Assert
    expect(errors).toEqual([expect.stringMatching(/duplicate chip id "test_chip"/)]);
  });

  it("accumulates rather than stopping at the first problem", () => {
    // Act
    const errors = validateChipSpecs(
      asSpecs([focusSpec(["eskara26_ghost"], "a"), focusSpec(["building_numbers"], "b")]),
      CATALOGUE,
    );

    // Assert
    expect(errors).toHaveLength(2);
  });

  it("assertValidChipSpecs throws the FATAL form the boot path expects", () => {
    // Act & Assert
    expect(() => assertValidChipSpecs(asSpecs([focusSpec(["nope"])]), CATALOGUE)).toThrow(
      /^FATAL \[map chips\]/,
    );
  });
});

const linkSpec = (id: string, actionType: string, actionValue: string): unknown => ({
  id,
  emoji: "\u{1F517}",
  label: { ko: "링크" },
  action: { kind: "link", actionType, actionValue },
  isReset: false,
  list: null,
});

describe("validateChipSpecs on a link chip", () => {
  it("leaves its target to the registry check", () => {
    // Act
    const errors = validateChipSpecs(asSpecs([linkSpec("lost", "miniapp", "no-such-app")]), CATALOGUE);

    // Assert
    expect(errors).toEqual([]);
  });

  it("still refuses a link chip that repeats an id", () => {
    // Act
    const errors = validateChipSpecs(
      asSpecs([linkSpec("same", "route", "/search"), linkSpec("same", "route", "/map/hssc")]),
      CATALOGUE,
    );

    // Assert
    expect(errors).toEqual(['duplicate chip id "same"']);
  });
});

describe("assertValidLinkChips", () => {
  it.each([
    ["external", "https://pf.kakao.com/_cjxexdG/chat"],
    ["webview", "/skku/lostandfound"],
    ["route", "/map/hssc"],
  ])("accepts a %s link to %p", (actionType, actionValue) => {
    // Act & Assert
    expect(() => assertValidLinkChips(asSpecs([linkSpec("ok", actionType, actionValue)]))).not.toThrow();
  });

  it.each([
    ["miniapp", "no-such-app"],
    ["external", "http://pf.kakao.com/_cjxexdG/chat"],
    ["webview", "https://evil.com/x"],
    ["route", "//evil.com"],
    ["route", ""],
  ])("refuses a %s link to %p, naming the chip", (actionType, actionValue) => {
    // Act & Assert
    expect(() => assertValidLinkChips(asSpecs([linkSpec("broken", actionType, actionValue)]))).toThrow(
      `FATAL [map chips]: 1 invalid chip definition(s):\n  - chip "broken": actionValue "${actionValue}" is not valid for "${actionType}"`,
    );
  });

  it("refuses a miniapp link chip even to a registered mini app: a code-held chip may not name one", () => {
    // Act & Assert
    expect(() => assertValidLinkChips(asSpecs([linkSpec("festival", "miniapp", "eskara-2026")]))).toThrow(
      'FATAL [map chips]: 1 invalid chip definition(s):\n  - chip "festival": actionValue "eskara-2026" is not valid for "miniapp"',
    );
  });

  it("passes the base chips", () => {
    // Act & Assert
    expect(() => assertValidLinkChips(BASE_CHIPS)).not.toThrow();
  });

  it("reports every broken link chip together and ignores the other kinds", () => {
    // Arrange
    const specs = asSpecs([
      linkSpec("a", "route", "campus"),
      { id: "w", emoji: "\u{1F6A9}", label: { ko: "x" }, action: { kind: "webview", url: "https://evil.com/x" } },
      linkSpec("b", "external", "/x"),
    ]);

    // Act & Assert
    expect(() => assertValidLinkChips(specs)).toThrow(/^FATAL \[map chips\]: 2 invalid chip definition\(s\):\n {2}- chip "a".*\n {2}- chip "b"/);
  });
});

const layersSpec = (id: string, layerIds: readonly string[]): unknown => ({
  id,
  emoji: "\u{1F68C}",
  label: { ko: "노선" },
  action: { kind: "layers", layerIds, camera: null },
  isReset: false,
  list: null,
});

describe("validateChipSpecs on a layers chip", () => {
  it("passes base layers that no focus chip may reach, since it needs no chip group", () => {
    // Act
    const errors = validateChipSpecs(asSpecs([layersSpec("routes", ["jongro02_route", "hssc_route"])]), CATALOGUE);

    // Assert
    expect(errors).toEqual([]);
  });

  it("rejects a layer id that is not a layer, naming the chip", () => {
    // Act
    const errors = validateChipSpecs(asSpecs([layersSpec("routes", ["jongro02_route", "ghost_route"])]), CATALOGUE);

    // Assert
    expect(errors).toEqual(['chip "routes": "ghost_route" is not a layer']);
  });

  it("rejects an empty layerIds, a chip that would do nothing", () => {
    // Act
    const errors = validateChipSpecs(asSpecs([layersSpec("routes", [])]), CATALOGUE);

    // Assert
    expect(errors).toEqual(['chip "routes": layerIds must not be empty']);
  });
});
