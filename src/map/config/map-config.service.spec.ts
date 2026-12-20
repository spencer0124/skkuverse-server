import { pick } from "../../infra/i18n";
import type { Clock } from "../../infra/clock";
import { FakeMapLayerSetRepository } from "../../../__tests__/helpers/fakes/map/map-layer-set.repository.fake";
import { FakeMapRepository } from "../../../__tests__/helpers/fakes/map/map.repository.fake";
import { asReal } from "../../../__tests__/helpers/fakes/public-of";
import { fixtureLayerSet, fixtureLayerSets, fixtureLayerSetRepository } from "../../../__tests__/helpers/map/layer-sets-fixture";
import type { MapLayerSetRepository } from "../layer-set/map-layer-set.repository";
import type { LayerSet } from "../layer-set/map-layer-set.schema";
import { MapLayerSetService } from "../layer-set/map-layer-set.service";
import { EVENT_CACHE_TTL_MS } from "../map.constants";
import type { MapRepository } from "../map.repository";
import { MapConfigService } from "./map-config.service";

const BASE_LAYER_COUNT = 7;

const CONFIG: LayerSet = fixtureLayerSet();

const CLOCK: Clock = { now: () => new Date("2026-10-01T03:00:00.000Z") };

const BASE_CHIPS = new MapLayerSetService(
  asReal<MapRepository>(new FakeMapRepository()),
  asReal<MapLayerSetRepository>(new FakeMapLayerSetRepository()),
  CLOCK,
).servedChipSpecs(null);
const EVENT_LAYER_IDS = new Set(CONFIG.layers.map((l) => l.id));

const mockFindActiveActivation = jest.fn<ReturnType<MapRepository["findActiveActivation"]>, [Date]>();
const findActiveActivation: MapRepository["findActiveActivation"] = mockFindActiveActivation;

describe("MapConfigService", () => {
  let config: MapConfigService;
  let layerSets: FakeMapLayerSetRepository;
  function freshServices(): void {
    const repository = new FakeMapRepository();
    repository.findActiveActivation = findActiveActivation;
    layerSets = fixtureLayerSetRepository();
    config = new MapConfigService(
      new MapLayerSetService(asReal<MapRepository>(repository), asReal<MapLayerSetRepository>(layerSets), CLOCK),
    );
  }
  const svc = {
    getMapConfig: (lang: "ko" | "en" | "zh") => config.getMapConfig(lang),
  };

  beforeEach(() => {
    freshServices();
    mockFindActiveActivation.mockReset();
    mockFindActiveActivation.mockResolvedValue(null);
  });

  it("getMapConfig labels the campuses per language and serves only the base layers off-season", async () => {
    // Act
    const ko = await svc.getMapConfig("ko");

    // Assert
    expect(ko.campuses).toHaveLength(2);
    expect(ko.layers).toHaveLength(BASE_LAYER_COUNT);
    expect(ko.campuses[0]!.label).toBe("인사캠");
    expect((await svc.getMapConfig("en")).campuses[0]!.label).toBe("HSSC");
  });

  it("sends a userConfigurable flag on every layer", async () => {
    // Arrange
    mockFindActiveActivation.mockResolvedValue({
      _id: "eskara-2026",
    } as Awaited<ReturnType<typeof findActiveActivation>>);

    // Act
    const ko = await svc.getMapConfig("ko");

    // Assert
    expect(ko.layers.length).toBe(BASE_LAYER_COUNT + CONFIG.layers.length);
    expect(ko.layers.length).toBeGreaterThan(0);

    expect(ko.layers.every((l) => typeof l.userConfigurable === "boolean")).toBe(true);
    const byId = new Map(ko.layers.map((l) => [l.id, l.userConfigurable]));
    expect(byId.get("building_numbers")).toBe(true);
    expect(byId.get("building_labels")).toBe(true);
    expect(byId.get("campus_geometry")).toBe(false);
  });

  it.each(["ko", "en", "zh"] as const)(
    "resolves every layer label in %s as a STRING, through the one I18n resolver",
    async (lang) => {
      // Arrange
      mockFindActiveActivation.mockResolvedValue({
        _id: "eskara-2026",
      } as Awaited<ReturnType<typeof findActiveActivation>>);

      // Act
      const res = await svc.getMapConfig(lang);

      // Assert
      for (const layer of res.layers) {
        expect(typeof layer.label).toBe("string");
        expect(layer.label.length).toBeGreaterThan(0);
      }
      for (const def of CONFIG.layers) {
        expect(res.layers.find((l) => l.id === def.id)!.label).toBe(pick(def.label, lang));
      }
    },
  );

  it("getMapConfig appends the live layer set's layers, as the config declares them", async () => {
    // Arrange
    mockFindActiveActivation.mockResolvedValue({
      _id: "eskara-2026",
    } as Awaited<ReturnType<typeof findActiveActivation>>);

    // Act
    const ko = await svc.getMapConfig("ko");

    // Assert
    const eventLayers = ko.layers.filter((l) => EVENT_LAYER_IDS.has(l.id));

    expect(eventLayers).toHaveLength(CONFIG.layers.length);
    expect(new Set(eventLayers.map((l) => l.endpoint))).toEqual(
      new Set(["/map/overlays/event"]),
    );
    for (const def of CONFIG.layers) {
      const served = eventLayers.find((l) => l.id === def.id)!;
      expect(served.markerStyle).toBe(def.markerStyle);
      expect(served.defaultVisibleWhen).toEqual(
        def.defaultVisibleWhen,
      );
    }
    expect(CONFIG.layers.some((l) => l.defaultVisibleWhen.kind === "never")).toBe(true);
    expect(CONFIG.layers.some((l) => l.defaultVisibleWhen.kind === "scheduled")).toBe(true);
    expect(eventLayers.find((l) => l.id === "eskara26_bar")!.label).toBe("주점");
  });

  it("serves the base layers only when the live layer set has no usable config", async () => {
    // Arrange
    mockFindActiveActivation.mockResolvedValue({
      _id: "eskara-2099",
    } as Awaited<ReturnType<typeof findActiveActivation>>);

    // Act
    const ko = await svc.getMapConfig("ko");

    // Assert
    expect(ko.layers.map((l) => l.id)).toEqual(["building_numbers", "building_labels", "campus_geometry", "jongro02_route", "jongro08_route", "jongro07_route", "hssc_route"]);
    expect(ko.chips.map((c) => c.id)).toEqual(BASE_CHIPS.map((c) => c.id));
  });

  it("serves the base layers only when the live layer set's config was REJECTED", async () => {
    // Arrange
    mockFindActiveActivation.mockResolvedValue({
      _id: "eskara-2026",
    } as Awaited<ReturnType<typeof findActiveActivation>>);
    const rejected = fixtureLayerSets();
    (rejected.layerSets[0] as { itemDefaults: { fallback: { layerId: string } } }).itemDefaults.fallback.layerId = "nope";
    layerSets.storeLayerSets(rejected);

    // Act
    const ko = await svc.getMapConfig("ko");

    // Assert
    expect(ko.layers.map((l) => l.id)).toEqual(["building_numbers", "building_labels", "campus_geometry", "jongro02_route", "jongro08_route", "jongro07_route", "hssc_route"]);
    expect(ko.chips.map((c) => c.id)).toEqual(BASE_CHIPS.map((c) => c.id));
  });

  it("getMapConfig keeps the festival through a database blip after a good read", async () => {
    // Arrange
    let clock = Date.now();
    const spy = jest.spyOn(Date, "now").mockImplementation(() => clock);
    try {
      mockFindActiveActivation.mockResolvedValue({
        _id: "eskara-2026",
      } as Awaited<ReturnType<typeof findActiveActivation>>);
      const before = await svc.getMapConfig("ko");

      // Act
      mockFindActiveActivation.mockRejectedValue(new Error("mongo down"));
      clock += EVENT_CACHE_TTL_MS;
      const during = await svc.getMapConfig("ko");

      // Assert
      expect(during.layers.map((l) => l.id)).toEqual(before.layers.map((l) => l.id));
      expect(during.layers.some((l) => EVENT_LAYER_IDS.has(l.id))).toBe(true);
    } finally {
      spy.mockRestore();
    }
  });

  it("getMapConfig keeps the base layers when the activation lookup throws", async () => {
    // Arrange
    mockFindActiveActivation.mockRejectedValue(new Error("mongo down"));

    // Act
    const ko = await svc.getMapConfig("ko");

    // Assert
    expect(ko.layers).toHaveLength(BASE_LAYER_COUNT);
    expect(ko.layers.map((l) => l.id)).toEqual([
      "building_numbers",
      "building_labels",
      "campus_geometry",
      "jongro02_route",
      "jongro08_route",
      "jongro07_route",
      "hssc_route",
    ]);
  });

  it("declares a chipGroupId on every layer, null on the building layers", async () => {
    // Arrange
    mockFindActiveActivation.mockResolvedValue({
      _id: "eskara-2026",
    } as Awaited<ReturnType<typeof findActiveActivation>>);

    // Act
    const ko = await svc.getMapConfig("ko");

    // Assert
    const groupById = new Map(ko.layers.map((l) => [l.id, l.chipGroupId]));

    expect(groupById.get("building_numbers")).toBeNull();
    expect(groupById.get("building_labels")).toBeNull();
    for (const layer of ko.layers.filter((l) => EVENT_LAYER_IDS.has(l.id))) {
      expect(layer.chipGroupId).toBe(CONFIG.layerSetId);
    }
  });

  it("gates the chips on the same activation read as the layers", async () => {
    // Act & Assert
    const dark = await svc.getMapConfig("ko");
    expect(dark.chips.map((c) => c.id)).toEqual(BASE_CHIPS.map((c) => c.id));
    expect(mockFindActiveActivation).toHaveBeenCalledTimes(1);

    mockFindActiveActivation.mockResolvedValue({
      _id: "eskara-2026",
    } as Awaited<ReturnType<typeof findActiveActivation>>);
    freshServices();

    const live = await svc.getMapConfig("ko");
    expect(live.chips).toHaveLength(BASE_CHIPS.length + 1 + CONFIG.chips.length);
  });

  it("never names a layer the same response does not carry", async () => {
    // Arrange
    mockFindActiveActivation.mockResolvedValue({
      _id: "eskara-2026",
    } as Awaited<ReturnType<typeof findActiveActivation>>);

    // Act
    const ko = await svc.getMapConfig("ko");

    // Assert
    const served = new Set(ko.layers.map((l) => l.id));
    const focusChips = ko.chips.filter((c) => c.action.kind === "focus");

    expect(focusChips.length).toBeGreaterThan(0);
    for (const chip of focusChips) {
      if (chip.action.kind !== "focus") continue;
      expect(chip.action.layerIds.length).toBeGreaterThan(0);
      for (const layerId of chip.action.layerIds) {
        expect(served.has(layerId)).toBe(true);
      }
    }
  });

  it("keeps the base chips when the activation lookup throws", async () => {
    // Arrange
    mockFindActiveActivation.mockRejectedValue(new Error("mongo down"));

    // Act
    const ko = await svc.getMapConfig("ko");

    // Assert
    expect(ko.chips.map((c) => c.id)).toEqual(BASE_CHIPS.map((c) => c.id));
  });

  it("serves the camera settings the app used to hardcode", async () => {
    // Act
    const ko = await svc.getMapConfig("ko");

    // Assert
    expect(ko.cameraDefaults.markerFocus).toEqual({
      zoom: 17.5,
      tilt: 0,
      bearing: 0,
      durationMs: 500,
    });
    expect(ko.cameraDefaults.campusFocus.durationMs).toBeGreaterThan(0);

    for (const campus of ko.campuses) {
      expect(campus.defaultTilt).toBe(0);
    }
    expect(Object.fromEntries(ko.campuses.map((c) => [c.id, c.defaultBearing]))).toEqual({
      hssc: 0,
      nsc: 6,
    });
  });

  it("serves the marker geometry the app used to hardcode", async () => {
    // Arrange
    mockFindActiveActivation.mockResolvedValue({
      _id: "eskara-2026",
    } as Awaited<ReturnType<typeof findActiveActivation>>);

    // Act
    const ko = await svc.getMapConfig("ko");

    // Assert
    const byId = new Map(ko.layers.map((l) => [l.id, l]));

    expect(byId.get("building_numbers")!.style).toMatchObject({ size: 16 });
    expect(byId.get("building_labels")!.style).toMatchObject({ zIndex: 100000 });

    const numbersMin = byId.get("building_numbers")!.style!.minZoom!;
    const labelsMin = byId.get("building_labels")!.style!.minZoom!;
    expect(numbersMin).toBeGreaterThan(labelsMin);
    for (const campus of ko.campuses) {
      expect(numbersMin).toBeLessThan(campus.defaultZoom);
    }

    const bar = byId.get("eskara26_bar")!;
    expect(bar.style).toMatchObject({ width: 22, height: 30 });
    expect(bar.style!.color).toBe(CONFIG.layers.find((l) => l.id === "eskara26_bar")!.color);
    expect(byId.get("building_numbers")!.style!.color).toBeUndefined();
  });

  it("draws a festival zone as a fill with no outline", async () => {
    // Arrange
    mockFindActiveActivation.mockResolvedValue({
      _id: "eskara-2026",
    } as Awaited<ReturnType<typeof findActiveActivation>>);

    // Act
    const ko = await svc.getMapConfig("ko");

    // Assert
    const zone = ko.layers.find((l) => l.id === "eskara26_control_entry")!;
    expect(zone).toBeDefined();

    expect(zone.style!.fillOpacity).toBeGreaterThan(0);
    expect(zone.style!.outlineWidth).toBe(0);
    expect(zone.style!.outlineColor).toBeUndefined();
  });

  it("sends no style.shape, leaving every place marker on the client's dot-then-pin default", async () => {
    // Arrange
    mockFindActiveActivation.mockResolvedValue({
      _id: "eskara-2026",
    } as Awaited<ReturnType<typeof findActiveActivation>>);

    // Act
    const ko = await svc.getMapConfig("ko");

    // Assert
    const placeDotLayers = ko.layers.filter((l) => l.markerStyle === "placeDot");

    const authoredPlaceDots = CONFIG.layers.filter((l) => l.markerStyle === "placeDot");
    expect(authoredPlaceDots.length).toBeGreaterThan(0);
    expect(placeDotLayers).toHaveLength(authoredPlaceDots.length);

    for (const layer of placeDotLayers) {
      expect(layer.style).toBeDefined();
      expect(Object.keys(layer.style ?? {})).not.toContain("shape");
    }
  });

  it("draws the building layers on both tabs, the route lines on the transit tab only and a festival layer on the map tab only", async () => {
    // Arrange
    mockFindActiveActivation.mockResolvedValue({
      _id: "eskara-2026",
    } as Awaited<ReturnType<typeof findActiveActivation>>);

    // Act
    const ko = await svc.getMapConfig("ko");

    // Assert
    const tabsById = new Map(ko.layers.map((l) => [l.id, l.tabs]));
    for (const id of ["building_numbers", "building_labels", "campus_geometry"]) {
      expect(tabsById.get(id)).toEqual(["map", "transit"]);
    }
    for (const id of ["jongro02_route", "jongro07_route", "jongro08_route", "hssc_route"]) {
      expect(tabsById.get(id)).toEqual(["transit"]);
    }
    const festivalLayers = ko.layers.filter((l) => EVENT_LAYER_IDS.has(l.id));
    expect(festivalLayers.length).toBeGreaterThan(0);
    for (const layer of festivalLayers) expect(layer).not.toHaveProperty("tabs");
  });

  it("keeps chipGroupId null on every layer the transit tab draws", async () => {
    // Act
    const ko = await svc.getMapConfig("ko");

    // Assert
    const transitLayers = ko.layers.filter((l) => l.tabs?.includes("transit"));
    expect(transitLayers.length).toBeGreaterThan(0);
    for (const layer of transitLayers) expect(layer.chipGroupId).toBeNull();
  });

  it.each(["ko", "en", "zh"] as const)("serves no shuttle routes chip in %s, while still serving the four route line layers", async (lang) => {
    // Act
    const served = await svc.getMapConfig(lang);

    // Assert
    expect(served.chips.find((c) => c.id === "shuttle_routes")).toBeUndefined();
    expect(served.chips.filter((c) => c.action.kind === "layers")).toEqual([]);
    const layerIds = served.layers.map((l) => l.id);
    expect(layerIds).toEqual(expect.arrayContaining(["jongro02_route", "jongro08_route", "jongro07_route", "hssc_route"]));
  });

  it.each([
    ["ko", "건물코드"],
    ["en", "Building Code"],
    ["zh", "建筑编号"],
  ] as const)("serves the building code chip in %s with an empty tabs, so the shared-map shell lists it in no tab", async (lang, label) => {
    // Act
    const served = await svc.getMapConfig(lang);

    // Assert
    expect(served.chips.find((c) => c.id === "building_code")).toEqual({
      id: "building_code",
      label,
      icon: { kind: "emoji", emoji: "🔢" },
      action: { kind: "link", actionType: "route", actionValue: "/search" },
      isReset: false,
      list: null,
      tabs: [],
    });
  });

  it.each(["ko", "en", "zh"] as const)("serves building_map, lost_found and inquiry to both tabs in %s, running where they are tapped", async (lang) => {
    // Act
    const served = await svc.getMapConfig(lang);

    // Assert
    const mirrored = served.chips.filter((c) => ["building_map", "lost_found", "inquiry"].includes(c.id));
    expect(mirrored.map((c) => c.id)).toEqual(["building_map", "lost_found", "inquiry"]);
    for (const chip of mirrored) {
      expect(chip.tabs).toEqual(["map", "transit"]);
      expect(chip).not.toHaveProperty("opensIn");
    }
  });

  it("keeps every festival chip on the map tab, stating neither tabs nor opensIn", async () => {
    // Arrange
    mockFindActiveActivation.mockResolvedValue({
      _id: "eskara-2026",
    } as Awaited<ReturnType<typeof findActiveActivation>>);

    // Act
    const ko = await svc.getMapConfig("ko");

    // Assert
    const baseIds = new Set(BASE_CHIPS.map((c) => c.id));
    const festivalChips = ko.chips.filter((c) => !baseIds.has(c.id));
    expect(festivalChips).toHaveLength(1 + CONFIG.chips.length);
    for (const chip of festivalChips) {
      expect(chip).not.toHaveProperty("tabs");
      expect(chip).not.toHaveProperty("opensIn");
    }
  });

});
