import fs from "fs";
import path from "path";

import type { Clock } from "../../../src/infra/clock";
import { fixtureMiniAppIds, fixtureMiniappsService } from "../../helpers/miniapps/registry-fixture";
import { MapEventService } from "../../../src/map/event/map-event.service";
import { MapLayerSetService } from "../../../src/map/layer-set/map-layer-set.service";
import type { MapLayerSetRepository } from "../../../src/map/layer-set/map-layer-set.repository";
import { fixtureLayerSetRepository } from "../../helpers/map/layer-sets-fixture";
import type { MapPlaceDoc } from "../../../src/map/map.document";
import type { MapRepository } from "../../../src/map/map.repository";
import { FakeMapRepository } from "../../helpers/fakes/map/map.repository.fake";
import { asReal } from "../../helpers/fakes/public-of";
import { srcLoader } from "../../helpers/src-loader";

const CLOCK: Clock = { now: () => new Date("2026-10-01T03:00:00.000Z") };

const mockFindActiveActivation = jest.fn<ReturnType<MapRepository["findActiveActivation"]>, [Date]>();

let repository: FakeMapRepository;
let service: MapEventService;
const getEventOverlays = () => service.getEventOverlays();

beforeEach(() => {
  repository = new FakeMapRepository();
  repository.findActiveActivation = mockFindActiveActivation;
  const real = asReal<MapRepository>(repository);
  const layerSet = new MapLayerSetService(real, asReal<MapLayerSetRepository>(fixtureLayerSetRepository()), CLOCK);
  service = new MapEventService(real, layerSet, fixtureMiniappsService());
});

const { parsePlacesFile } = require("../../../scripts/lib/map-places-file");

const REAL_FILE = path.join(
  __dirname,
  "../../../scripts/data/eskara-2026-places.json",
);

const LAYER_SET_ID = "eskara-2026";

type Authored = { lat?: number; lng?: number; geometry?: WireGeometry };

function sheetCoordsById(): Map<string, Authored> {
  const raw = JSON.parse(fs.readFileSync(REAL_FILE, "utf8"));
  const out = new Map<string, Authored>();
  for (const place of raw.places) {
    out.set(`${LAYER_SET_ID}-${place.id}`, {
      lat: place.lat,
      lng: place.lng,
      geometry: place.geometry,
    });
  }
  return out;
}

type WireGeometry = { type: string; coordinates: unknown };

function rewound(geometry: WireGeometry): WireGeometry {
  if (geometry.type !== "Polygon") return geometry;
  return {
    type: "Polygon",
    coordinates: (geometry.coordinates as [number, number][][]).map((ring) =>
      [...ring].reverse(),
    ),
  };
}

function positionsOf(overlay: { geometry: { coordinates: unknown } }): [number, number][] {
  const flat = (overlay.geometry.coordinates as unknown[]).flat(2) as number[];
  const out: [number, number][] = [];
  for (let i = 0; i < flat.length; i += 2) out.push([flat[i]!, flat[i + 1]!]);
  return out;
}

describe("event overlay coordinates, end to end from the survey sheet", () => {
  it("emits every place at the coordinates the sheet recorded", async () => {
    const raw = fs.readFileSync(REAL_FILE, "utf8");
    const { docs, errors } = parsePlacesFile(raw, { layerSetId: LAYER_SET_ID, miniAppIds: fixtureMiniAppIds(), load: srcLoader });

    expect(errors).toEqual([]);
    expect(docs.length).toBeGreaterThan(50);

    mockFindActiveActivation.mockResolvedValue({ _id: LAYER_SET_ID } as Awaited<
      ReturnType<MapRepository["findActiveActivation"]>
    >);
    repository.places = docs as MapPlaceDoc[];

    const { overlays: markers } = await getEventOverlays();
    const expected = sheetCoordsById();

    expect(markers).toHaveLength(docs.length);

    for (const marker of markers) {
      const ref = expected.get(marker.id)!;
      expect(ref).toBeDefined();
      if (ref.geometry) {
        expect([ref.geometry, rewound(ref.geometry)]).toContainEqual(marker.geometry);
      } else {
        expect(marker.geometry).toEqual({
          type: "Point",
          coordinates: [ref.lng, ref.lat],
        });
      }
    }
  });

  it("puts every overlay on the Korean peninsula, not in the ocean", async () => {
    const raw = fs.readFileSync(REAL_FILE, "utf8");
    const { docs } = parsePlacesFile(raw, { layerSetId: LAYER_SET_ID, miniAppIds: fixtureMiniAppIds(), load: srcLoader });

    mockFindActiveActivation.mockResolvedValue({ _id: LAYER_SET_ID } as Awaited<
      ReturnType<MapRepository["findActiveActivation"]>
    >);
    repository.places = docs as MapPlaceDoc[];

    const { overlays: markers } = await getEventOverlays();

    expect(markers.length).toBeGreaterThan(0);
    for (const m of markers) {
      for (const [lng, lat] of positionsOf(m)) {
        expect(lat).toBeGreaterThan(33);
        expect(lat).toBeLessThan(39);
        expect(lng).toBeGreaterThan(124);
        expect(lng).toBeLessThan(132);
      }
    }
  });
});
