const mockLogger = { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() };
jest.mock("../../infra/logger", () => mockLogger);

import type { Clock } from "../../infra/clock";
import { FakeMiniappsRepository } from "../../../__tests__/helpers/fakes/miniapps/miniapps.repository.fake";
import { fixtureMiniappsService, miniappsServiceOver } from "../../../__tests__/helpers/miniapps/registry-fixture";
import { MapLayerSetService } from "../layer-set/map-layer-set.service";
import type { MapLayerSetRepository } from "../layer-set/map-layer-set.repository";
import { fixtureLayerSet, fixtureLayerSetRepository } from "../../../__tests__/helpers/map/layer-sets-fixture";
import { EVENT_CACHE_TTL_MS } from "../map.constants";
import type { MapPlaceDoc } from "../map.document";
import type { MapRepository } from "../map.repository";
import { presentationFor } from "../map.rules";
import { MapEventService } from "./map-event.service";
import { logText } from "../../../__tests__/helpers/log-text";
import { FakeMapRepository } from "../../../__tests__/helpers/fakes/map/map.repository.fake";
import { asReal } from "../../../__tests__/helpers/fakes/public-of";

const CLOCK: Clock = { now: () => new Date("2026-10-01T03:00:00.000Z") };

const mockFindActiveActivation = jest.fn<ReturnType<MapRepository["findActiveActivation"]>, [Date]>();

let repository: FakeMapRepository;
let mockPlaces: jest.SpyInstance<ReturnType<MapRepository["listPlacesByLayerSetId"]>, [string]>;

function newService(): MapEventService {
  const real = asReal<MapRepository>(repository);
  const layerSet = new MapLayerSetService(real, asReal<MapLayerSetRepository>(fixtureLayerSetRepository()), CLOCK);
  return new MapEventService(real, layerSet, fixtureMiniappsService());
}

let service: MapEventService;
const getEventOverlays = () => service.getEventOverlays();
const clearEventOverlaysCache = (): void => {
  service = newService();
};

beforeEach(() => {
  repository = new FakeMapRepository();
  repository.findActiveActivation = mockFindActiveActivation;
  mockPlaces = jest.spyOn(repository, "listPlacesByLayerSetId");
  clearEventOverlaysCache();
});

const CONFIG = fixtureLayerSet();

const DAY_1 = {
  startAt: new Date("2026-10-01T09:00:00.000Z"),
  endAt: new Date("2026-10-01T15:00:00.000Z"),
};
const DAY_2 = {
  startAt: new Date("2026-10-02T09:00:00.000Z"),
  endAt: new Date("2026-10-02T15:00:00.000Z"),
};

function place(over: Record<string, unknown> = {}) {
  return {
    _id: "eskara-2026-booth-01",
    layerSetId: "eskara-2026",
    campus: "nsc",
    category: "booth",
    location: { type: "Point", coordinates: [126.971747, 37.294452] },
    title: { ko: "우끼끼친", en: "Ukkikki" },
    subtitle: { ko: "생명공학대학 학생회" },
    hours: [DAY_1, DAY_2],
    fields: [],
    actions: [],
    order: 10,
    updatedAt: new Date(),
    ...over,
  };
}

function arrange(docs: unknown[]) {
  repository.places = docs as MapPlaceDoc[];
  return { placesFind: mockPlaces };
}

describe("MapEventService.getEventOverlays", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockFindActiveActivation.mockResolvedValue({
      _id: "eskara-2026",
    } as Awaited<ReturnType<MapRepository["findActiveActivation"]>>);
  });

  it("scans once for any number of concurrent requests", async () => {
    // Arrange
    const { placesFind } = arrange([place()]);

    // Act
    await Promise.all([getEventOverlays(), getEventOverlays(), getEventOverlays()]);
    await getEventOverlays();

    // Assert
    expect(placesFind).toHaveBeenCalledTimes(1);
    expect(mockFindActiveActivation).toHaveBeenCalledTimes(1);
  });

  it("serves the last projection when a re-scan fails", async () => {
    // Arrange
    let clock = Date.now();
    const spy = jest.spyOn(Date, "now").mockImplementation(() => clock);

    // Act & Assert
    try {
      const { placesFind } = arrange([place()]);
      const first = await getEventOverlays();

      placesFind.mockRejectedValue(new Error("mongo down"));
      clock += 2 * EVENT_CACHE_TTL_MS;
      await expect(getEventOverlays()).resolves.toBe(first);
    } finally {
      spy.mockRestore();
    }
  });

  it("returns nothing when no activation is live", async () => {
    // Arrange
    mockFindActiveActivation.mockResolvedValue(null);

    // Act & Assert
    await expect(getEventOverlays()).resolves.toEqual({ overlays: [] });
    expect(mockPlaces).not.toHaveBeenCalled();
  });

  it("returns nothing when the live layer set has no config this build knows", async () => {
    // Arrange
    mockFindActiveActivation.mockResolvedValue({
      _id: "eskara-2099",
    } as Awaited<ReturnType<MapRepository["findActiveActivation"]>>);

    // Act & Assert
    await expect(getEventOverlays()).resolves.toEqual({ overlays: [] });
    expect(mockPlaces).not.toHaveBeenCalled();
  });

  it("projects one document to one overlay", async () => {
    // Arrange
    arrange([place()]);

    // Act
    const { overlays: markers } = await getEventOverlays();

    // Assert
    expect(markers).toHaveLength(1);
    expect(markers[0]).toEqual({
      kind: "marker",
      id: "eskara-2026-booth-01",
      layerId: "eskara26_booth",
      campus: "nsc",
      geometry: { type: "Point", coordinates: [126.971747, 37.294452] },
      text: { ko: "우끼끼친", en: "Ukkikki" },
      subtitle: { ko: "생명공학대학 학생회", en: "생명공학대학 학생회" },
      hours: [
        { startAt: "2026-10-01T09:00:00.000Z", endAt: "2026-10-01T15:00:00.000Z", label: null },
        { startAt: "2026-10-02T09:00:00.000Z", endAt: "2026-10-02T15:00:00.000Z", label: null },
      ],
      fields: [],
      actions: [],
      order: 10,
      facets: { day: ["day1", "day2"], org: [] },
      orderByOption: {},
      pinPriority: presentationFor(CONFIG, "booth").pinPriority,
      locationAccuracy: "exact",
      tap: { kind: "event", placeId: "eskara-2026-booth-01" },
    });
  });

  it("scans the live layer set and nothing else — one cursor, no join", async () => {
    // Arrange
    const { placesFind } = arrange([place()]);

    // Act
    await getEventOverlays();

    // Assert
    expect(placesFind).toHaveBeenCalledTimes(1);
    expect(placesFind).toHaveBeenCalledWith("eskara-2026");
  });

  it("keeps every opening window, in the order it was authored", async () => {
    // Arrange
    arrange([place()]);

    // Act
    const { overlays: markers } = await getEventOverlays();

    // Assert
    expect(markers[0]!.hours).toEqual([
      { startAt: "2026-10-01T09:00:00.000Z", endAt: "2026-10-01T15:00:00.000Z", label: null },
      { startAt: "2026-10-02T09:00:00.000Z", endAt: "2026-10-02T15:00:00.000Z", label: null },
    ]);
  });

  it("serves an open-ended, labelled window rather than dropping the place", async () => {
    // Arrange
    arrange([
      place({
        hours: [
          {
            startAt: new Date("2026-10-02T03:00:00.000Z"),
            endAt: new Date("2026-10-02T05:00:00.000Z"),
            label: { ko: "단체 입장", en: "Group entry" },
          },
          { startAt: new Date("2026-10-02T05:00:00.000Z"), endAt: null, label: { ko: "개별 입장" } },
        ],
      }),
    ]);

    // Act
    const { overlays: markers } = await getEventOverlays();

    // Assert
    expect(markers[0]!.hours).toEqual([
      {
        startAt: "2026-10-02T03:00:00.000Z",
        endAt: "2026-10-02T05:00:00.000Z",
        label: { ko: "단체 입장", en: "Group entry" },
      },
      { startAt: "2026-10-02T05:00:00.000Z", endAt: null, label: { ko: "개별 입장", en: "개별 입장" } },
    ]);
  });

  it("carries an always-open place through as an empty window list", async () => {
    // Arrange
    arrange([place({ _id: "toilet", category: "facility", hours: [] })]);

    // Act
    const { overlays: markers } = await getEventOverlays();

    // Assert
    expect(markers[0]!.hours).toEqual([]);
    expect(markers[0]!.layerId).toBe("eskara26_facility");
  });

  it("files every place on the layer its category resolves to", async () => {
    // Arrange
    const docs = [
      place({ _id: "bar-1", category: "bar" }),
      place({ _id: "booth-1", category: "booth" }),
      place({ _id: "unmapped-1", category: "전시" }),
    ];
    arrange(docs);

    // Act
    const { overlays: markers } = await getEventOverlays();

    // Assert
    expect(markers.map((m) => m.id).sort()).toEqual(["bar-1", "booth-1", "unmapped-1"]);
    for (const marker of markers) {
      const category = docs.find((d) => d._id === marker.id)!.category;
      const presentation = presentationFor(CONFIG, category);
      expect(marker.layerId).toBe(presentation.layerId);
      expect(marker.kind).toBe("marker");
      if (marker.kind === "marker") {
        expect(marker.pinPriority).toBe(presentation.pinPriority);
      }
      expect(CONFIG.layers.some((l) => l.id === marker.layerId)).toBe(true);
    }
  });

  it("files an unmapped category under the fallback layer rather than dropping it", async () => {
    // Arrange
    arrange([place({ category: "전시" })]);

    // Act
    const { overlays: markers } = await getEventOverlays();

    // Assert
    expect(markers).toHaveLength(1);
    expect(markers[0]!.layerId).toBe(CONFIG.itemDefaults.fallback.layerId);
  });

  it("taps through to the place itself, not to a plot", async () => {
    // Arrange
    arrange([place({ _id: "nightbar-nareun" }), place({ _id: "nightbar-f1" })]);

    // Act
    const { overlays: markers } = await getEventOverlays();

    // Assert
    expect(markers.map((m) => m.tap)).toEqual([
      { kind: "event", placeId: "nightbar-nareun" },
      { kind: "event", placeId: "nightbar-f1" },
    ]);
  });

  it("takes campus from the document that holds the coordinates", async () => {
    // Arrange
    arrange([place({ campus: "hssc" })]);

    // Act
    const { overlays: markers } = await getEventOverlays();

    // Assert
    expect(markers[0]!.campus).toBe("hssc");
  });

  it("falls back to Korean when a title has no English", async () => {
    // Arrange
    arrange([place({ title: { ko: "에라의 불시착" } })]);

    // Act
    const { overlays: markers } = await getEventOverlays();

    // Assert
    expect(markers[0]!.text).toEqual({ ko: "에라의 불시착", en: "에라의 불시착" });
    expect("zh" in markers[0]!.text).toBe(false);
  });

  it("carries an ops-authored Chinese title through to the wire", async () => {
    // Arrange
    arrange([place({ title: { ko: "우끼끼친", en: "Ukkikki", zh: "乌key" } })]);

    // Act
    const { overlays: markers } = await getEventOverlays();

    // Assert
    expect(markers[0]!.text).toEqual({ ko: "우끼끼친", en: "Ukkikki", zh: "乌key" });
  });

  it("serves a null subtitle when ops authored none", async () => {
    // Arrange
    arrange([place({ subtitle: null })]);

    // Act
    const { overlays: markers } = await getEventOverlays();

    // Assert
    expect(markers[0]!.subtitle).toBeNull();
  });

  it("keeps card fields in their authored order, with their labels", async () => {
    // Arrange
    arrange([
      place({
        fields: [
          { label: { ko: "메뉴", en: "Menu" }, value: { ko: "골뱅이소면 · 감자튀김" } },
          { label: { ko: "안내" }, value: { ko: "현금만 받아요", zh: "只收现金" } },
        ],
      }),
    ]);

    // Act
    const { overlays: markers } = await getEventOverlays();

    // Assert
    expect(markers[0]!.fields).toEqual([
      { label: { ko: "메뉴", en: "Menu" }, value: { ko: "골뱅이소면 · 감자튀김", en: "골뱅이소면 · 감자튀김" } },
      { label: { ko: "안내", en: "안내" }, value: { ko: "현금만 받아요", en: "현금만 받아요", zh: "只收现金" } },
    ]);
  });

  it("carries sheet actions through, resolving a webview path to a complete URL", async () => {
    // Arrange
    arrange([
      place({
        actions: [
          {
            id: "timetable",
            label: { ko: "타임테이블 보기", en: "Timetable" },
            actionType: "webview",
            actionValue: "/eskara/timetable",
            style: "primary",
          },
        ],
      }),
    ]);

    // Act
    const { overlays: markers } = await getEventOverlays();

    // Assert
    expect(markers[0]!.actions).toHaveLength(1);
    const action = markers[0]!.actions[0]!;
    expect(action.label).toEqual({ ko: "타임테이블 보기", en: "Timetable" });
    expect(action.style).toBe("primary");
    expect(action.actionValue).toMatch(/^https:\/\/[^/]+\/eskara\/timetable$/);
  });

  describe("action validation — one bad button, not one lost booth", () => {
    async function actionsFor(action: Record<string, unknown>) {
      arrange([place({ actions: [action] })]);
      clearEventOverlaysCache();
      const { overlays: markers } = await getEventOverlays();
      return markers[0]!.actions;
    }

    const label = { ko: "안내" };

    it("drops a webview pointing off the webview origin", async () => {
      // Act & Assert
      expect(
        await actionsFor({
          id: "evil",
          label,
          actionType: "webview",
          actionValue: "https://evil.example.com/steal",
        }),
      ).toEqual([]);
    });

    it("drops a value carrying whitespace, which a spreadsheet paste supplies", async () => {
      // Act & Assert
      expect(
        await actionsFor({
          id: "sponsor",
          label,
          actionType: "external",
          actionValue: "https://www.skku.edu/\n",
        }),
      ).toEqual([]);
    });

    it("requires a route to be root-relative", async () => {
      // Act & Assert
      expect(
        await actionsFor({
          id: "r",
          label,
          actionType: "route",
          actionValue: "//evil.example.com",
        }),
      ).toEqual([]);
      expect(
        await actionsFor({
          id: "r",
          label,
          actionType: "route",
          actionValue: "/(tabs)/transit",
        }),
      ).toHaveLength(1);
    });

    it("keeps a mini-app target naming a registered mini app, verbatim", async () => {
      // Act
      const kept = await actionsFor({
        id: "wristband",
        label,
        actionType: "miniapp",
        actionValue: "eskara-2026/eskara/wristband",
      });

      // Assert
      expect(kept).toHaveLength(1);
      expect(kept[0]!.actionValue).toBe("eskara-2026/eskara/wristband");
    });

    it.each([
      ["an unregistered mini app", "no-such-app/x"],
      ["a URL instead of a target", "https://eskara.miniapp.skkuverse.com/eskara"],
      ["a path that names another host", "eskara-2026//evil.example.com"],
    ])("drops a miniapp action naming %s", async (_l, actionValue) => {
      // Act & Assert
      expect(
        await actionsFor({ id: "m", label, actionType: "miniapp", actionValue }),
      ).toEqual([]);
    });

    it("keeps content prose, which may hold spaces and newlines", async () => {
      // Act
      const kept = await actionsFor({
        id: "reward",
        label,
        actionType: "content",
        actionValue: "도장 4개 — 추첨 볼 1개\n도장 5개 — 키링",
      });

      // Assert
      expect(kept).toHaveLength(1);
      expect(kept[0]!.actionValue).toContain("\n");
    });

    it("drops a button whose label is blank in every language", async () => {
      // Act & Assert
      expect(
        await actionsFor({
          id: "blank",
          label: { ko: "" },
          actionType: "content",
          actionValue: "본문",
        }),
      ).toEqual([]);
    });

    it("drops an unknown action type rather than shipping it", async () => {
      // Act & Assert
      expect(
        await actionsFor({
          id: "future",
          label,
          actionType: "teleport",
          actionValue: "https://example.com",
        }),
      ).toEqual([]);
    });

    it("keeps the good buttons when one is bad", async () => {
      // Arrange
      arrange([
        place({
          actions: [
            { id: "ok", label, actionType: "content", actionValue: "본문" },
            { id: "bad", label, actionType: "webview", actionValue: "https://evil.example.com" },
          ],
        }),
      ]);

      // Act
      const { overlays: markers } = await getEventOverlays();

      // Assert
      expect(markers[0]!.actions.map((a) => a.id)).toEqual(["ok"]);
    });
  });

  describe("an unusable document must not take the festival down", () => {

    it("skips a legacy document from the pre-collapse schema", async () => {
      // Arrange
      const legacy = {
        _id: "nsc-daybooth-01",
        layerSetId: "eskara-2026",
        campus: "nsc",
        name: { ko: "주간부스 1번" },
        location: { type: "Point", coordinates: [126.971096, 37.295473] },
        lifecycle: "active",
      };
      arrange([legacy, place()]);

      // Act
      const { overlays: markers } = await getEventOverlays();

      // Assert
      expect(markers.map((m) => m.id)).toEqual(["eskara-2026-booth-01"]);
    });

    it("skips a document whose window has no start", async () => {
      // Arrange
      arrange([place({ _id: "no-start", hours: [{ startAt: null, endAt: null }] }), place()]);

      // Act
      const { overlays: markers } = await getEventOverlays();

      // Assert
      expect(markers.map((m) => m.id)).toEqual(["eskara-2026-booth-01"]);
    });

    it("skips a document whose hours or fields are not arrays", async () => {
      // Arrange
      arrange([place({ _id: "no-hours", hours: undefined }), place()]);

      // Act
      const { overlays: markers } = await getEventOverlays();

      // Assert
      expect(markers.map((m) => m.id)).toEqual(["eskara-2026-booth-01"]);
    });

    it("skips a blank title rather than drawing an invisible pin", async () => {
      // Arrange
      arrange([place({ _id: "blank", title: { ko: "" } }), place()]);

      // Act
      const { overlays: markers } = await getEventOverlays();

      // Assert
      expect(markers.map((m) => m.id)).toEqual(["eskara-2026-booth-01"]);
    });

    it("keeps a title that exists only in a language the reader does not use", async () => {
      // Arrange
      arrange([place({ title: { ko: "", zh: "乌key" } })]);

      // Act
      const { overlays: markers } = await getEventOverlays();

      // Assert
      expect(markers[0]!.text.ko).toBe("乌key");
      expect(markers[0]!.text.en).toBe("乌key");
    });

    it("logs a dropped button instead of losing it silently", async () => {
      // Arrange
      arrange([
        place({
          actions: [
            {
              id: "bad",
              label: { ko: "안내" },
              actionType: "webview",
              actionValue: "https://evil.example.com",
            },
          ],
        }),
      ]);

      // Act
      const { overlays: markers } = await getEventOverlays();

      // Assert
      expect(markers[0]!.actions).toEqual([]);
      expect(mockLogger.warn).toHaveBeenCalled();
    });
  });

  it("omits an absent action style rather than inventing one", async () => {
    // Arrange
    arrange([
      place({
        actions: [
          {
            id: "reward",
            label: { ko: "리워드 안내" },
            actionType: "content",
            actionValue: "도장을 모아 오세요.",
          },
        ],
      }),
    ]);

    // Act
    const { overlays: markers } = await getEventOverlays();

    // Assert
    expect("style" in markers[0]!.actions[0]!).toBe(false);
  });
});

describe("MapEventService.getEventOverlays — zones and route lines", () => {
  const RING: [number, number][] = [
    [126.9714, 37.2944],
    [126.9724, 37.2944],
    [126.9724, 37.2954],
    [126.9714, 37.2954],
    [126.9714, 37.2944],
  ];

  it("draws a Polygon place as a polygon, from the same cursor as the pins", async () => {
    // Arrange
    arrange([
      place(),
      place({
        _id: "eskara-2026-zone-01",
        location: { type: "Polygon", coordinates: [RING] },
      }),
    ]);

    // Act
    const { overlays } = await getEventOverlays();

    // Assert
    expect(overlays.map((o) => o.kind).sort()).toEqual(["marker", "polygon"]);
    const zone = overlays.find((o) => o.kind === "polygon")!;
    expect(zone.geometry).toEqual({ type: "Polygon", coordinates: [RING] });
  });

  it("rewinds a clockwise ring on the way to the wire", async () => {
    // Arrange
    const backwards = [...RING].reverse();
    arrange([
      place({
        _id: "eskara-2026-zone-01",
        location: { type: "Polygon", coordinates: [backwards] },
      }),
    ]);

    // Act
    const { overlays } = await getEventOverlays();
    const zone = overlays[0]!;

    // Assert
    expect(zone.kind).toBe("polygon");
    if (zone.kind === "polygon") {
      expect(zone.geometry.coordinates[0]).toEqual(RING);
    }
  });

  it("draws a LineString place as a path", async () => {
    // Arrange
    arrange([
      place({ _id: "eskara-2026-route-01", location: { type: "LineString", coordinates: RING } }),
    ]);

    // Act
    const { overlays } = await getEventOverlays();

    // Assert
    expect(overlays[0]!.kind).toBe("path");
  });

  it("gives a zone the same tap envelope a booth gets", async () => {
    // Arrange
    arrange([
      place({ _id: "eskara-2026-zone-01", location: { type: "Polygon", coordinates: [RING] } }),
    ]);

    // Act
    const { overlays } = await getEventOverlays();

    // Assert
    expect(overlays[0]!.tap).toEqual({
      kind: "event",
      placeId: "eskara-2026-zone-01",
    });
  });

  it("skips a structurally broken ring instead of 500ing the festival", async () => {
    // Arrange
    arrange([
      place(),
      place({
        _id: "eskara-2026-broken-01",
        location: { type: "Polygon", coordinates: [null] },
      }),
    ]);

    // Act
    const { overlays } = await getEventOverlays();

    // Assert
    expect(overlays).toHaveLength(1);
    expect(overlays[0]!.id).toBe("eskara-2026-booth-01");
  });

  it("skips a ring too short to bound an area", async () => {
    // Arrange
    arrange([
      place({
        _id: "eskara-2026-thin-01",
        location: { type: "Polygon", coordinates: [[RING[0], RING[1], RING[0]]] },
      }),
    ]);

    // Act & Assert
    await expect(getEventOverlays()).resolves.toEqual({ overlays: [] });
  });

  it("skips a geometry this build has no renderer for, and counts it", async () => {
    // Arrange
    arrange([
      place(),
      place({
        _id: "eskara-2026-bad-01",
        location: { type: "MultiPolygon", coordinates: [[RING]] },
      }),
    ]);

    // Act
    const { overlays } = await getEventOverlays();

    // Assert
    expect(overlays).toHaveLength(1);
    expect(overlays[0]!.id).toBe("eskara-2026-booth-01");
  });
});

describe("MapEventService.getEventOverlays — list facets", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockFindActiveActivation.mockResolvedValue({
      _id: "eskara-2026",
    } as Awaited<ReturnType<MapRepository["findActiveActivation"]>>);
  });

  const at = (kst: string) => {
    const startAt = new Date(`${kst}+09:00`);
    return { startAt, endAt: new Date(startAt.getTime() + 3_600_000) };
  };

  async function facetsFor(over: Record<string, unknown>) {
    arrange([place(over)]);
    const { overlays } = await getEventOverlays();
    return overlays[0]!;
  }

  it("puts a one-night pub on its night only", async () => {
    // Act
    const o = await facetsFor({ hours: [at("2026-10-02T18:00:00")] });

    // Assert
    expect(o.facets.day).toEqual(["day2"]);
  });

  it("puts a pub open both nights under both days — the council's 양일 rule", async () => {
    // Act
    const o = await facetsFor({ hours: [at("2026-10-01T18:00:00"), at("2026-10-02T18:00:00")] });

    // Assert
    expect(o.facets.day).toEqual(["day1", "day2"]);
  });

  it("keeps a window running past midnight on the night it opened", async () => {
    // Act
    const o = await facetsFor({
      hours: [{ startAt: new Date("2026-10-01T23:00:00+09:00"), endAt: new Date("2026-10-02T02:00:00+09:00") }],
    });

    // Assert
    expect(o.facets.day).toEqual(["day1"]);
  });

  it("treats each day's window as half-open at the cut-over", async () => {
    // Act & Assert
    expect((await facetsFor({ hours: [at("2026-10-02T05:59:59")] })).facets.day).toEqual(["day1"]);
    clearEventOverlaysCache();
    expect((await facetsFor({ hours: [at("2026-10-02T06:00:00")] })).facets.day).toEqual(["day2"]);
  });

  it("puts an always-open place in every day", async () => {
    // Act
    const o = await facetsFor({ hours: [] });

    // Assert
    expect(o.facets.day).toEqual(["day1", "day2"]);
  });

  it("puts a place outside every day in none — still served, just in no day tab", async () => {
    // Act
    const o = await facetsFor({ hours: [at("2026-10-03T11:00:00")] });

    // Assert
    expect(o.facets.day).toEqual([]);
  });

  it("carries an authored tag through, and keys every facet even when untagged", async () => {
    // Act & Assert
    expect((await facetsFor({ facets: { org: ["council"] } })).facets).toEqual({
      day: ["day1", "day2"],
      org: ["council"],
    });
    clearEventOverlaysCache();
    expect((await facetsFor({})).facets.org).toEqual([]);
  });

  it("drops and logs a tag the config does not offer, keeping the rest", async () => {
    // Act
    const o = await facetsFor({ facets: { org: ["council", "sponsor", "council"], price: ["cheap"] } });

    // Assert
    expect(o.facets.org).toEqual(["council"]);
    expect(o.facets).not.toHaveProperty("price");
    const message = logText(mockLogger.warn.mock.calls.at(-1));
    expect(message).toMatch(/facets\.org has no option "sponsor"/);
    expect(message).toMatch(/facets\.price is not a facet/);
  });

  it("ignores a hand-authored day — the day comes from hours, never twice", async () => {
    // Act
    const o = await facetsFor({ hours: [at("2026-10-01T18:00:00")], facets: { day: ["day2"] } });

    // Assert
    expect(o.facets.day).toEqual(["day1"]);
    expect(logText(mockLogger.warn.mock.calls.at(-1))).toMatch(/facets\.day is derived from hours/);
  });

  it("carries orderByOption through, dropping keys that name no option and non-numbers", async () => {
    // Act
    const o = await facetsFor({ orderByOption: { day1: 3, day2: 11, day3: 1, org: 2, council: "x" } });

    // Assert
    expect(o.orderByOption).toEqual({ day1: 3, day2: 11 });
    expect(logText(mockLogger.warn.mock.calls.at(-1))).toMatch(/orderByOption\.day3/);
  });

  it("does not choke on a malformed facets value typed straight into Mongo", async () => {
    // Act
    const o = await facetsFor({ facets: { org: "council" }, orderByOption: [1, 2] });

    // Assert
    expect(o.facets.org).toEqual([]);
    expect(o.orderByOption).toEqual({});
  });
});

describe("MapEventService.getEventOverlays with the registry unavailable", () => {
  let unreachable: FakeMiniappsRepository;

  beforeEach(() => {
    jest.clearAllMocks();
    mockFindActiveActivation.mockResolvedValue({ _id: "eskara-2026" } as Awaited<ReturnType<MapRepository["findActiveActivation"]>>);
    unreachable = new FakeMiniappsRepository();
    unreachable.failWith = new Error("server selection timed out");
    const real = asReal<MapRepository>(repository);
    const layerSet = new MapLayerSetService(real, asReal<MapLayerSetRepository>(fixtureLayerSetRepository()), CLOCK);
    service = new MapEventService(real, layerSet, miniappsServiceOver(unreachable, CLOCK));
  });

  it("serves every place, keeping its other buttons and dropping its miniapp one, and logs the registry at error", async () => {
    // Arrange
    const label = { ko: "안내" };
    arrange([
      place({
        actions: [
          { id: "wristband", label, actionType: "miniapp", actionValue: "eskara-2026/eskara/wristband" },
          { id: "map", label, actionType: "route", actionValue: "/map/hssc" },
        ],
      }),
    ]);

    // Act
    const { overlays } = await getEventOverlays();

    // Assert
    expect(overlays.map((overlay) => overlay.id)).toEqual(["eskara-2026-booth-01"]);
    expect(overlays[0]!.actions.map((action) => action.id)).toEqual(["map"]);
    expect(mockLogger.error).toHaveBeenCalledWith(expect.objectContaining({ event: "map.event_overlays.registry_unavailable", layerSetId: "eskara-2026" }), expect.any(String));
  });

  it("reads no registry when no festival is live", async () => {
    // Arrange
    mockFindActiveActivation.mockResolvedValue(null);

    // Act
    const { overlays } = await getEventOverlays();

    // Assert
    expect(overlays).toEqual([]);
    expect(unreachable.readCount).toBe(0);
    expect(mockLogger.error).not.toHaveBeenCalled();
  });
});
