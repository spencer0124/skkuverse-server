import type { NestExpressApplication } from "@nestjs/platform-express";
import request from "supertest";

import { BuildingRepository } from "../../../src/building/building.repository";
import { MapCampusModule } from "../../../src/map/campus/map-campus.module";
import { MapConfigModule } from "../../../src/map/config/map-config.module";
import { MapEventDetailsModule } from "../../../src/map/event-details/map-event-details.module";
import { MapEventModule } from "../../../src/map/event/map-event.module";
import { BASE_CHIPS } from "../../../src/map/layer-set/map-layer-set.constants";
import { MapLayerSetModule } from "../../../src/map/layer-set/map-layer-set.module";
import { MapModule } from "../../../src/map/map.module";
import { MapRepository } from "../../../src/map/map.repository";
import { MapLayerSetRepository } from "../../../src/map/layer-set/map-layer-set.repository";
import { fixtureLayerSet, fixtureLayerSetRepository } from "../../helpers/map/layer-sets-fixture";
import { FakeBuildingRepository } from "../../helpers/fakes/building/building.repository.fake";
import { FakeMapRepository } from "../../helpers/fakes/map/map.repository.fake";
import { Clock } from "../../../src/infra/clock";
import { buildTestApp } from "../../helpers/nest/build-test-app";
import { expectWire } from "../../helpers/contracts/expect-wire";
import { mapConfig } from "../../../src/map/config/map-config.wire";

const CLOCK: Clock = { now: () => new Date("2026-10-14T03:00:00.000Z") };

const mockFindActiveActivation = jest.fn<ReturnType<MapRepository["findActiveActivation"]>, [Date]>();
const findActiveActivation: MapRepository["findActiveActivation"] = mockFindActiveActivation;

const CONFIG = fixtureLayerSet();

describe("GET /map/config (real map services)", () => {
  let app: NestExpressApplication;
  let httpServer: ReturnType<NestExpressApplication["getHttpServer"]>;
  beforeEach(async () => {
    const mapRepository = new FakeMapRepository();
    mapRepository.findActiveActivation = findActiveActivation;
    app = await buildTestApp({
      imports: [MapModule, MapLayerSetModule, MapConfigModule, MapCampusModule, MapEventModule, MapEventDetailsModule],
      overrides: [
        { provide: BuildingRepository, useValue: new FakeBuildingRepository() },
        { provide: MapRepository, useValue: mapRepository },
        { provide: MapLayerSetRepository, useValue: fixtureLayerSetRepository() },
        { provide: Clock, useValue: CLOCK },
      ],
      role: "api",
    });
    httpServer = app.getHttpServer();
    mockFindActiveActivation.mockReset();
    mockFindActiveActivation.mockResolvedValue(null);
  });

  afterEach(async () => {
    await app.close();
  });

  it("carries the chips and the camera defaults through the envelope", async () => {
    // Act
    const res = await request(httpServer).get("/map/config");

    // Assert
    expect(res.status).toBe(200);
    expect(res.body.meta).toEqual({ lang: "ko" });

    const { chips, cameraDefaults, layers, campuses } = res.body.data;

    expect(chips.map((c: { id: string }) => c.id)).toEqual(
      BASE_CHIPS.map((c) => c.id),
    );
    expect(cameraDefaults.markerFocus).toEqual({
      zoom: 17.5,
      tilt: 0,
      bearing: 0,
      durationMs: 500,
    });
    expect(campuses[0].defaultTilt).toBe(0);

    expect(layers[0]).toHaveProperty("chipGroupId", null);
    expect(JSON.stringify(res.body)).toContain('"chipGroupId":null');

    expect(layers[0]).toHaveProperty("defaultVisibleWhen", { kind: "always" });
    expect(layers.every((l: { defaultVisibleWhen?: unknown }) => l.defaultVisibleWhen)).toBe(true);
  });

  it("serves the four permanent link chips with no festival live, as the wire declares", async () => {
    // Act
    const res = await request(httpServer).get("/map/config");

    // Assert
    expect(res.status).toBe(200);
    expectWire(mapConfig, res.body.data);
    expect(res.body.data.chips).toEqual([
      {
        id: "building_map",
        label: "건물지도",
        icon: { kind: "emoji", emoji: "🏢" },
        action: { kind: "link", actionType: "route", actionValue: "/map/hssc" },
        isReset: false,
        list: null,
        tabs: ["map", "transit"],
      },
      {
        id: "building_code",
        label: "건물코드",
        icon: { kind: "emoji", emoji: "🔢" },
        action: { kind: "link", actionType: "route", actionValue: "/search" },
        isReset: false,
        list: null,
        tabs: [],
      },
      {
        id: "lost_found",
        label: "분실물",
        icon: { kind: "emoji", emoji: "🧳" },
        action: { kind: "link", actionType: "webview", actionValue: "https://webview.skkuverse.com/skku/lostandfound" },
        isReset: false,
        list: null,
        tabs: ["map", "transit"],
      },
      {
        id: "inquiry",
        label: "문의하기",
        icon: { kind: "emoji", emoji: "💬" },
        action: { kind: "link", actionType: "external", actionValue: "https://pf.kakao.com/_cjxexdG/chat" },
        isReset: false,
        list: null,
        tabs: ["map", "transit"],
      },
    ]);
  });

  it("carries the transit tab lens through the envelope with no chip for the route lines, as the wire declares", async () => {
    // Act
    const res = await request(httpServer).get("/map/config");

    // Assert
    expect(res.status).toBe(200);
    expectWire(mapConfig, res.body.data);
    const chipIds = res.body.data.chips.map((c: { id: string }) => c.id);
    expect(chipIds).not.toContain("shuttle_routes");
    expect(res.body.data.chips.filter((c: { action: { kind: string } }) => c.action.kind === "layers")).toEqual([]);
    const tabsById = new Map(res.body.data.layers.map((l: { id: string; tabs?: string[] }) => [l.id, l.tabs]));
    expect(tabsById.get("building_numbers")).toEqual(["map", "transit"]);
    for (const id of ["jongro02_route", "jongro08_route", "jongro07_route", "hssc_route"]) {
      expect(tabsById.get(id)).toEqual(["transit"]);
    }
  });

  it("adds the festival chips while an activation is open", async () => {
    // Arrange
    mockFindActiveActivation.mockResolvedValue({
      _id: "eskara-2026",
    } as Awaited<ReturnType<typeof findActiveActivation>>);

    // Act
    const res = await request(httpServer)
      .get("/map/config")
      .set("Accept-Language", "en");

    // Assert
    expect(res.status).toBe(200);
    expect(res.body.meta.lang).toBe("en");
    expect(res.body.data.chips).toHaveLength(BASE_CHIPS.length + 1 + CONFIG.chips.length);
    expect(res.body.data.chips[BASE_CHIPS.length].id).toBe("eskara-2026_all");

    expect(
      res.body.data.chips.slice(BASE_CHIPS.length).map((c: { id: string }) => c.id),
    ).toEqual([
      "eskara-2026_all",
      "eskara26_view_bar",
      "eskara26_view_booth",
      "eskara26_view_food",
      "eskara26_view_entry",
      "eskara26_view_facility",
      "eskara26_view_control",
    ]);

    const foodChip = res.body.data.chips.find(
      (c: { id: string }) => c.id === "eskara26_view_food",
    );
    expect(foodChip.label).toBe("Food trucks");
    const foodLayer = res.body.data.layers.find(
      (l: { id: string }) => l.id === "eskara26_food",
    );
    expect(foodLayer.label).toBe(foodChip.label);
    expect(foodChip.icon).toEqual({ kind: "emoji", emoji: "🚚" });
    expect(foodChip.action).toEqual({
      kind: "focus",
      camera: {
        lat: 37.2962298,
        lng: 126.9716456,
        zoom: 17.2,
        tilt: 0,
        bearing: 6,
        durationMs: 500,
      },
      layerIds: ["eskara26_food"],
    });
    expect(foodChip.isReset).toBe(false);

    const resetWire = res.body.data.chips.find(
      (c: { id: string }) => c.id === "eskara-2026_all",
    );
    expect(resetWire.isReset).toBe(true);
    expect(resetWire.label).toBe("ESKARA");
    expect(resetWire.icon).toEqual({ kind: "emoji", emoji: "🌊" });
    expect(resetWire.action.layerIds.length).toBeGreaterThan(0);
    expect(resetWire.action.layerIds).not.toContain("eskara26_facility");
    expect(
      res.body.data.chips.filter((c: { isReset: boolean }) => c.isReset),
    ).toHaveLength(1);

    const barLayer = res.body.data.layers.find(
      (l: { id: string }) => l.id === "eskara26_bar",
    );
    expect(barLayer.defaultVisibleWhen).toEqual({
      kind: "scheduled",
      windows: [{ start: "18:00", end: "04:00" }],
    });
    const barChip = res.body.data.chips.find(
      (c: { id: string }) => c.id === "eskara26_view_bar",
    );
    expect(barChip.label).toBe("Bars");
    expect(barLayer.label).toBe("Bars");

    expect(
      res.body.data.chips.filter(
        (c: { action: { kind: string } }) => c.action.kind === "webview",
      ),
    ).toHaveLength(0);
  });

  it("serves each list's facets and sort, labels in the request's language", async () => {
    // Arrange
    mockFindActiveActivation.mockResolvedValue({
      _id: "eskara-2026",
    } as Awaited<ReturnType<typeof findActiveActivation>>);

    const chipsIn = async (lang: string) =>
      (await request(httpServer).get("/map/config").set("Accept-Language", lang)).body.data
        .chips as Array<{ id: string; list: any }>;
    const byId = (chips: Array<{ id: string; list: any }>, id: string) =>
      chips.find((c) => c.id === id)!;

    // Act
    const ko = await chipsIn("ko");
    const en = await chipsIn("en");

    // Assert
    const booth = byId(ko, "eskara26_view_booth").list;
    expect(booth).toEqual({
      facets: [
        {
          id: "day",
          label: "일자",
          select: "required",
          options: [
            {
              id: "day1",
              label: "10/1(목)",
              window: { startAt: "2026-09-30T21:00:00.000Z", endAt: "2026-10-01T21:00:00.000Z" },
            },
            {
              id: "day2",
              label: "10/2(금)",
              window: { startAt: "2026-10-01T21:00:00.000Z", endAt: "2026-10-02T21:00:00.000Z" },
            },
          ],
        },
        {
          id: "org",
          label: "운영",
          select: "optional",
          options: [
            { id: "council", label: "총학생회", window: null },
            { id: "club", label: "학생단체", window: null },
          ],
        },
      ],
      sort: { key: "order", scopeFacetId: "day" },
    });
    expect(byId(ko, "eskara26_view_food").list.sort).toEqual({ key: "title", scopeFacetId: null });
    expect(byId(ko, "eskara26_view_bar").list.facets.map((f: { id: string }) => f.id)).toEqual(["day"]);

    expect(byId(ko, "eskara-2026_all").list).toBeNull();
    expect(byId(ko, "eskara26_view_facility").list).toBeNull();

    expect(byId(en, "eskara26_view_booth").list.facets[0].options[0].label).toBe("Oct 1 (Thu)");
    expect(byId(en, "eskara26_view_booth").list.facets[1].options[1].label).toBe("Student groups");
  });
});
