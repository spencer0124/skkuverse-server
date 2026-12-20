import fs from "fs";
import path from "path";

const { parsePlacesFile } = require("../../../scripts/lib/map-places-file");

import { presentationFor } from "../../../src/map/map.rules";
import { fixtureLayerSet } from "../../helpers/map/layer-sets-fixture";
import { fixtureMiniAppIds } from "../../helpers/miniapps/registry-fixture";

const CONFIG = fixtureLayerSet();
const DAY_FACET = CONFIG.facets.find((f) => f.id === "day")!;

const LAYER_SET_ID = "eskara-2026";
const REAL_FILE = path.join(__dirname, "../../../scripts/data/eskara-2026-places.json");

function parse(overrides: Record<string, unknown> = {}, placeOver: Record<string, unknown> = {}) {
  const doc = {
    layerSetId: LAYER_SET_ID,
    campus: "nsc",
    places: [
      {
        id: "bar-01",
        category: "bar",
        lat: 37.294749,
        lng: 126.97076,
        title: "슈퍼 정통 X 경영 브라더스",
        hours: [
          { startAt: "2026-08-27T18:00:00+09:00", endAt: "2026-08-28T00:00:00+09:00" },
        ],
        order: 70,
        ...placeOver,
      },
    ],
    ...overrides,
  };
  return parsePlacesFile(JSON.stringify(doc), { layerSetId: LAYER_SET_ID, miniAppIds: fixtureMiniAppIds() });
}

function soleError(result: { errors: string[] }): string {
  expect(result.errors).toHaveLength(1);
  return result.errors[0]!;
}

function positionsOf(geometry: { type: string; coordinates: unknown }): [number, number][] {
  const c = geometry.coordinates;
  if (geometry.type === "Point") return [c as [number, number]];
  if (geometry.type === "LineString") return c as [number, number][];
  return (c as [number, number][][]).flat();
}

describe("parsePlacesFile — the committed sheet", () => {
  const raw = fs.readFileSync(REAL_FILE, "utf8");
  const { docs, errors } = parsePlacesFile(raw, { layerSetId: LAYER_SET_ID, miniAppIds: fixtureMiniAppIds() });

  it("parses with no errors", () => {
    // Act & Assert
    expect(errors).toEqual([]);
    expect(docs.length).toBeGreaterThan(50);
  });

  it("uses only categories the stored layer set maps", () => {
    // Act
    const unmapped = [...new Set((docs as Array<{ category: string }>).map((d) => d.category))].filter(
      (category) => !(category in CONFIG.itemDefaults.byCategory),
    );

    // Assert
    expect(unmapped).toEqual([]);
  });

  it("emits one document per place, with no day marker anywhere in the id", () => {
    // Act & Assert
    for (const d of docs) {
      expect(d._id).not.toMatch(/-d\d+(-|$)/);
    }

    expect(new Set(docs.map((d: { _id: string }) => d._id)).size).toBe(docs.length);
  });

  it("gives a booth that runs both days two windows on ONE document", () => {
    // Act
    const twoDay = docs.filter((d: { hours: unknown[] }) => d.hours.length === 2);

    // Assert
    expect(twoDay.length).toBeGreaterThan(20);
  });

  it("leaves the always-open places with no windows at all", () => {
    // Act
    const always = docs.filter((d: { hours: unknown[] }) => d.hours.length === 0);

    // Assert
    expect(always.length).toBeGreaterThan(0);
  });

  it("starts every window inside a configured festival day", () => {
    // Arrange
    const days = DAY_FACET.options.map((o) => o.window!);
    const strays: string[] = [];

    // Act
    for (const d of docs) {
      for (const w of d.hours as { startAt: Date }[]) {
        if (!days.some((day) => w.startAt >= day.from && w.startAt < day.until)) {
          strays.push(`${d._id} @ ${w.startAt.toISOString()}`);
        }
      }
    }

    // Assert
    expect(strays).toEqual([]);
  });

  it("never puts two places with overlapping hours on one coordinate", () => {
    // Arrange
    const endOf = (w: { endAt: Date | null }) => w.endAt ?? new Date(8.64e15);
    const overlaps = (
      a: { startAt: Date; endAt: Date | null }[],
      b: { startAt: Date; endAt: Date | null }[],
    ) =>
      a.length === 0 || b.length === 0
        ? true
        : a.some((x) => b.some((y) => x.startAt < endOf(y) && y.startAt < endOf(x)));

    const byCoord = new Map<string, typeof docs>();
    for (const d of docs.filter((x) => x.location.type === "Point")) {
      const [lng, lat] = d.location.coordinates as [number, number];
      const key = `${lat.toFixed(6)},${lng.toFixed(6)}`;
      byCoord.set(key, [...(byCoord.get(key) ?? []), d]);
    }

    const priorityOf = (category: string) => presentationFor(CONFIG, category).pinPriority;
    const covers = (
      head: { startAt: Date; endAt: Date | null }[],
      member: { startAt: Date; endAt: Date | null }[],
    ) =>
      head.length === 0 ||
      (member.length > 0 &&
        member.every((w) => head.some((h) => h.startAt <= w.startAt && endOf(w) <= endOf(h))));
    const hasHead = (group: typeof docs) =>
      group.some((head) =>
        group.every(
          (d) =>
            d === head ||
            (priorityOf(head.category) > priorityOf(d.category) && covers(head.hours, d.hours)),
        ),
      );

    const clashes: string[] = [];

    // Act
    for (const [key, group] of byCoord) {
      if (hasHead(group)) {
        continue;
      }
      for (let i = 0; i < group.length; i++) {
        for (let j = i + 1; j < group.length; j++) {
          if (overlaps(group[i].hours, group[j].hours)) {
            clashes.push(`${group[i]._id} vs ${group[j]._id} @ ${key}`);
          }
        }
      }
    }

    // Assert
    expect(clashes).toEqual([]);
  });

  it("stacks every food truck under the 푸드트럭 구역 pin, inside the drawn zone", () => {
    // Arrange
    const byId = new Map<string, (typeof docs)[number]>(docs.map((d) => [d._id, d]));
    const pin = byId.get(`${LAYER_SET_ID}-food-zone-pin`)!;
    const zone = byId.get(`${LAYER_SET_ID}-food-zone`)!;

    // Act
    const trucks = docs.filter((d) => d.category === "food");

    // Assert
    expect(trucks.length).toBe(17);

    const keyOf = (d: (typeof docs)[number]) => {
      const [lng, lat] = d.location.coordinates as [number, number];
      return `${lat.toFixed(6)},${lng.toFixed(6)}`;
    };
    expect(new Set(trucks.map(keyOf))).toEqual(new Set([keyOf(pin)]));
    expect(presentationFor(CONFIG, pin.category).pinPriority).toBeGreaterThan(
      presentationFor(CONFIG, "food").pinPriority,
    );

    expect(zone.location.type).toBe("Polygon");
    const foodChip = CONFIG.chips.find((c) => c.layerIds.includes("eskara26_food"))!;
    for (const head of [zone, pin]) {
      const presentation = presentationFor(CONFIG, head.category);
      expect(presentation.layerId).toBe(presentationFor(CONFIG, "food").layerId);
      expect(presentation.interactive).toBe(true);
      expect(presentation.tapChip).toBe(foodChip.id);
      expect(head.detail ?? null).toBeNull();
    }

    const [x, y] = pin.location.coordinates as [number, number];
    const ring = (zone.location.coordinates as [number, number][][])[0]!;
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i]!;
      const [xj, yj] = ring[j]!;
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    expect(inside).toBe(true);
  });

  it("puts every place on the Korean peninsula, not in the ocean", () => {
    // Act & Assert
    for (const d of docs) {
      for (const [lng, lat] of positionsOf(d.location)) {
        expect(lat).toBeGreaterThan(33);
        expect(lat).toBeLessThan(39);
        expect(lng).toBeGreaterThan(124);
        expect(lng).toBeLessThan(132);
      }
    }
  });
});

describe("parsePlacesFile — identity and shape", () => {
  it("prefixes each id with the layer set, so ids are unique across festivals", () => {
    // Act
    const { docs } = parse();

    // Assert
    expect(docs[0]._id).toBe("eskara-2026-bar-01");
    expect(docs[0].layerSetId).toBe(LAYER_SET_ID);
  });

  it("converts named lat/lng into GeoJSON [lng, lat]", () => {
    // Act
    const { docs } = parse();

    // Assert
    expect(docs[0].location).toEqual({
      type: "Point",
      coordinates: [126.97076, 37.294749],
    });
  });

  it("rejects a latitude outside ±90, which is what a swap looks like", () => {
    // Act & Assert
    expect(soleError(parse({}, { lat: 126.97076, lng: 37.294749 }))).toMatch(/lat/);
  });

  it("rejects a file whose layerSetId is not the one being imported", () => {
    // Act & Assert
    expect(soleError(parse({ layerSetId: "eskara-2027" }))).toMatch(/layerSetId/);
  });

  it("rejects two places sharing an id", () => {
    // Arrange
    const result = parse({}, {});

    // Act
    const doubled = JSON.parse(
      JSON.stringify({
        layerSetId: LAYER_SET_ID,
        campus: "nsc",
        places: [
          { id: "x", category: "bar", lat: 37.29, lng: 126.97, title: "a", hours: [], order: 1 },
          { id: "x", category: "bar", lat: 37.29, lng: 126.97, title: "b", hours: [], order: 2 },
        ],
      }),
    );

    // Assert
    expect(result.errors).toEqual([]);
    expect(
      soleError(parsePlacesFile(JSON.stringify(doubled), { layerSetId: LAYER_SET_ID, miniAppIds: fixtureMiniAppIds() })),
    ).toMatch(/duplicate/);
  });

  it("rejects a blank title", () => {
    // Act & Assert
    expect(soleError(parse({}, { title: "   " }))).toMatch(/title/);
  });

  it("returns no document for a place with any problem, so the count means places", () => {
    // Act
    const { docs, errors } = parse({}, { lat: 999, order: "seventy" });

    // Assert
    expect(docs).toEqual([]);
    expect(errors.length).toBeGreaterThan(1);
  });

  it("requires an explicit order rather than inventing one", () => {
    // Act & Assert
    expect(soleError(parse({}, { order: undefined }))).toMatch(/order/);
  });
});

describe("parsePlacesFile — the old format fails loudly", () => {
  it("rejects a `days` key by name", () => {
    // Act
    const message = soleError(parse({}, { days: [1, 2] }));

    // Assert
    expect(message).toMatch(/days/);
    expect(message).toMatch(/hours/);
  });

  it("rejects the relative time base the session file used", () => {
    // Act & Assert
    expect(soleError(parse({ timeBase: "relative" }))).toMatch(/timeBase/);
  });
});

describe("parsePlacesFile — opening hours", () => {
  it("parses each window into real Dates", () => {
    // Act
    const { docs } = parse();

    // Assert
    expect(docs[0].hours).toEqual([
      {
        startAt: new Date("2026-08-27T18:00:00+09:00"),
        endAt: new Date("2026-08-28T00:00:00+09:00"),
        label: null,
      },
    ]);
  });

  it("treats an absent hours list as always open", () => {
    // Act
    const { docs, errors } = parse({}, { hours: undefined });

    // Assert
    expect(errors).toEqual([]);
    expect(docs[0].hours).toEqual([]);
  });

  it("reads an absent or null end as unannounced, not as always open", () => {
    // Act
    const { docs, errors } = parse({}, {
      hours: [
        { startAt: "2026-10-02T12:00:00+09:00" },
        { startAt: "2026-10-02T14:00:00+09:00", endAt: null },
      ],
    });

    // Assert
    expect(errors).toEqual([]);
    expect(docs[0].hours).toEqual([
      { startAt: new Date("2026-10-02T12:00:00+09:00"), endAt: null, label: null },
      { startAt: new Date("2026-10-02T14:00:00+09:00"), endAt: null, label: null },
    ]);
  });

  it("rejects a window without a start", () => {
    // Act & Assert
    expect(
      soleError(parse({}, { hours: [{ endAt: "2026-08-27T18:00:00+09:00" }] })),
    ).toMatch(/startAt/);
  });

  it("reads a window label as I18n", () => {
    // Act
    const { docs, errors } = parse({}, {
      hours: [
        {
          startAt: "2026-10-02T12:00:00+09:00",
          endAt: "2026-10-02T14:00:00+09:00",
          label: { ko: "단체 입장", en: "Group entry" },
        },
      ],
    });

    // Assert
    expect(errors).toEqual([]);
    expect(docs[0].hours[0].label).toEqual({ ko: "단체 입장", en: "Group entry" });
  });

  it("rejects a blank window label", () => {
    // Act & Assert
    expect(
      soleError(
        parse({}, { hours: [{ startAt: "2026-10-02T12:00:00+09:00", label: " " }] }),
      ),
    ).toMatch(/label/);
  });

  it("rejects a window that ends before it starts", () => {
    // Act & Assert
    expect(
      soleError(
        parse({}, {
          hours: [
            { startAt: "2026-08-27T18:00:00+09:00", endAt: "2026-08-27T09:00:00+09:00" },
          ],
        }),
      ),
    ).toMatch(/before/);
  });

  it("rejects an unparseable instant instead of storing Invalid Date", () => {
    // Act
    const { errors } = parse({}, { hours: [{ startAt: "18:00", endAt: "24:00" }] });

    // Assert
    expect(errors).toHaveLength(2);
    expect(errors.join(" ")).toMatch(/startAt "18:00"/);
    expect(errors.join(" ")).toMatch(/endAt "24:00"/);
  });
});

describe("parsePlacesFile — text and cards", () => {
  it("accepts a bare string as Korean shorthand", () => {
    // Act
    const { docs } = parse();

    // Assert
    expect(docs[0].title).toEqual({ ko: "슈퍼 정통 X 경영 브라더스" });
  });

  it("keeps an authored en and zh", () => {
    // Act
    const { docs } = parse({}, { title: { ko: "우끼끼친", en: "Ukkikki", zh: "乌key" } });

    // Assert
    expect(docs[0].title).toEqual({ ko: "우끼끼친", en: "Ukkikki", zh: "乌key" });
  });

  it("defaults subtitle, fields and actions to stated emptiness", () => {
    // Act
    const { docs } = parse();

    // Assert
    expect(docs[0].subtitle).toBeNull();
    expect(docs[0].fields).toEqual([]);
    expect(docs[0].actions).toEqual([]);
  });

  it("keeps card fields in their authored order with their labels", () => {
    // Act
    const { docs } = parse({}, {
      fields: [
        { label: "메뉴", value: "골뱅이소면" },
        { label: { ko: "안내" }, value: { ko: "현금만", zh: "只收现金" } },
      ],
    });

    // Assert
    expect(docs[0].fields).toEqual([
      { label: { ko: "메뉴" }, value: { ko: "골뱅이소면" } },
      { label: { ko: "안내" }, value: { ko: "현금만", zh: "只收现金" } },
    ]);
  });

  it("rejects an unknown action type", () => {
    // Act & Assert
    expect(
      soleError(
        parse({}, {
          actions: [
            { id: "x", label: "가기", actionType: "teleport", actionValue: "/x" },
          ],
        }),
      ),
    ).toMatch(/actionType/);
  });

  it("keeps a mini-app target as authored", () => {
    // Act
    const { docs, errors } = parse({}, {
      actions: [
        { id: "w", label: "팔찌 안내", actionType: "miniapp", actionValue: "eskara-2026/eskara/wristband" },
      ],
    });

    // Assert
    expect(errors).toEqual([]);
    expect(docs[0].actions[0].actionValue).toBe("eskara-2026/eskara/wristband");
  });

  it.each([
    ["an unregistered mini app", "no-such-app/x", /unregistered/],
    ["a URL rather than a target", "https://eskara.miniapp.skkuverse.com/eskara", /mini-app target/],
    ["a path that names another host", "eskara-2026//evil.com", /mini-app target/],
  ])("fails the import on a miniapp value naming %s", (_l, actionValue, message) => {
    // Act & Assert
    expect(
      soleError(
        parse({}, { actions: [{ id: "m", label: "가기", actionType: "miniapp", actionValue }] }),
      ),
    ).toMatch(message);
  });

  it("keeps a root-relative webview value for the server to resolve", () => {
    // Act
    const { docs, errors } = parse({}, {
      actions: [
        { id: "entry", label: "입장 안내", actionType: "webview", actionValue: "/eskara/entry" },
      ],
    });

    // Assert
    expect(errors).toEqual([]);
    expect(docs[0].actions[0].actionValue).toBe("/eskara/entry");
  });
});

describe("parsePlacesFile — pasted geometry", () => {
  const RING = [
    [126.9704, 37.2901],
    [126.9714, 37.2901],
    [126.9714, 37.2911],
    [126.9704, 37.2911],
    [126.9704, 37.2901],
  ];

  function withGeometry(geometry: unknown) {
    return parse({}, { lat: undefined, lng: undefined, geometry });
  }

  it("stores a pasted Polygon exactly as authored", () => {
    // Act
    const { docs, errors } = withGeometry({ type: "Polygon", coordinates: [RING] });

    // Assert
    expect(errors).toEqual([]);
    expect(docs[0].location).toEqual({ type: "Polygon", coordinates: [RING] });
  });

  it("stores a pasted LineString exactly as authored", () => {
    // Act
    const { docs, errors } = withGeometry({ type: "LineString", coordinates: RING });

    // Assert
    expect(errors).toEqual([]);
    expect(docs[0].location).toEqual({ type: "LineString", coordinates: RING });
  });

  it("refuses a place carrying both a pasted geometry and named lat/lng", () => {
    // Act
    const { docs, errors } = parse({}, {
      geometry: { type: "Polygon", coordinates: [RING] },
    });

    // Assert
    expect(docs).toHaveLength(0);
    expect(soleError({ errors })).toMatch(/has both lat\/lng and geometry/);
  });

  it("refuses a place carrying neither", () => {
    // Act
    const { docs, errors } = parse({}, { lat: undefined, lng: undefined });

    // Assert
    expect(docs).toHaveLength(0);
    expect(errors.join(" ")).toMatch(/is not a latitude/);
  });

  it("refuses a Point in the pasted form — one spelling per thing", () => {
    // Act
    const { errors } = withGeometry({
      type: "Point",
      coordinates: [126.9704, 37.2901],
    });

    // Assert
    expect(soleError({ errors })).toMatch(/is not authored here — write named lat\/lng/);
  });

  it("refuses a geometry type this build cannot draw", () => {
    // Act
    const { errors } = withGeometry({ type: "MultiPolygon", coordinates: [[RING]] });

    // Assert
    expect(soleError({ errors })).toMatch(/type must be one of/);
  });

  it("reports BOTH coordinates when a named pair is wholly out of range", () => {
    // Act
    const { docs, errors } = parse({}, { lat: 999, lng: 999 });

    // Assert
    expect(docs).toHaveLength(0);
    expect(errors.filter((e: string) => /\.lat |\.lng /.test(e))).toHaveLength(2);
  });

  it("catches a wholesale [lat, lng] paste on the first vertex", () => {
    // Arrange
    const swapped = RING.map(([lng, lat]) => [lat, lng]);

    // Act
    const { docs, errors } = withGeometry({ type: "Polygon", coordinates: [swapped] });

    // Assert
    expect(docs).toHaveLength(0);
    expect(errors.join(" ")).toMatch(/is not a longitude|lat and lng may be swapped/);
  });

  it("refuses an unclosed ring, naming the fix", () => {
    // Act
    const { errors } = withGeometry({
      type: "Polygon",
      coordinates: [RING.slice(0, -1)],
    });

    // Assert
    expect(errors.join(" ")).toMatch(/is not closed — repeat the first position as the last/);
  });

  it("refuses a ring with too few positions to close", () => {
    // Act
    const { errors } = withGeometry({
      type: "Polygon",
      coordinates: [[RING[0], RING[1], RING[0]]],
    });

    // Assert
    expect(soleError({ errors })).toMatch(/needs at least 4/);
  });

  it("refuses a LineString with a single position", () => {
    // Act
    const { errors } = withGeometry({ type: "LineString", coordinates: [RING[0]] });

    // Assert
    expect(soleError({ errors })).toMatch(/at least 2 positions/);
  });

  it("does NOT reject a ring for its winding direction", () => {
    // Arrange
    const backwards = [...RING].reverse();

    // Act
    const { docs, errors } = withGeometry({ type: "Polygon", coordinates: [backwards] });

    // Assert
    expect(errors).toEqual([]);
    expect(docs[0].location.coordinates[0]).toEqual(backwards);
  });
});

describe("parsePlacesFile — the committed sheet against the list facets", () => {
  const { docs } = parsePlacesFile(fs.readFileSync(REAL_FILE, "utf8"), {
    layerSetId: LAYER_SET_ID,
    miniAppIds: fixtureMiniAppIds(),
  });
  type Doc = {
    _id: string;
    category: string;
    hours: { startAt: Date }[];
    facets: Record<string, string[]>;
    orderByOption: Record<string, number>;
  };
  const facetById = new Map(CONFIG.facets.map((f) => [f.id, f]));
  const listChips = CONFIG.chips.filter((c) => c.list);
  const placesOf = (layerIds: string[]): Doc[] =>
    (docs as Doc[]).filter((d) => layerIds.includes(presentationFor(CONFIG, d.category).layerId));
  const daysOf = (d: Doc) =>
    d.hours.length === 0
      ? DAY_FACET.options.map((o) => o.id)
      : DAY_FACET.options
          .filter((o) => d.hours.some((w) => w.startAt >= o.window!.from && w.startAt < o.window!.until))
          .map((o) => o.id);

  it("ships lists for 주점, 부스 and 푸드트럭", () => {
    // Act & Assert
    expect(listChips.map((c) => c.id).sort()).toEqual([
      "eskara26_view_bar",
      "eskara26_view_booth",
      "eskara26_view_food",
    ]);
  });

  it("puts every listed place on at least one day", () => {
    // Arrange
    const missing: string[] = [];

    // Act
    for (const chip of listChips) {
      for (const d of placesOf(chip.layerIds)) {
        for (const id of chip.list!.facetIds) {
          if (facetById.get(id)!.source !== "hours") continue;
          if (daysOf(d).length === 0) missing.push(`${chip.id}: ${d._id} has no ${id}`);
        }
      }
    }

    // Assert
    expect(missing).toEqual([]);
  });

  it("gives every place of a day-ordered list an order for each day it is on", () => {
    // Arrange
    const missing: string[] = [];

    // Act
    for (const chip of listChips) {
      const scope = chip.list!.sort.scopeFacetId;
      if (scope === null) continue;
      expect(scope).toBe("day");
      for (const d of placesOf(chip.layerIds)) {
        for (const day of daysOf(d)) {
          if (!Object.hasOwn(d.orderByOption, day)) missing.push(`${d._id} has no orderByOption.${day}`);
        }
      }
    }

    // Assert
    expect(missing).toEqual([]);
  });

  it("tags every place of a list with a tag facet exactly once, with an offered value", () => {
    // Arrange
    const wrong: string[] = [];

    // Act
    for (const chip of listChips) {
      for (const id of chip.list!.facetIds) {
        const facet = facetById.get(id)!;
        if (facet.source !== "tag") continue;
        const offered = new Set(facet.options.map((o) => o.id));
        for (const d of placesOf(chip.layerIds)) {
          const values = d.facets[id] ?? [];
          if (values.length !== 1 || !offered.has(values[0]!)) {
            wrong.push(`${d._id}: facets.${id} = ${JSON.stringify(values)}`);
          }
        }
      }
    }

    // Assert
    expect(wrong).toEqual([]);
  });

  it("authors only tag facets, and only option ids the config offers", () => {
    // Arrange
    const wrong: string[] = [];
    const optionIds = new Set(CONFIG.facets.flatMap((f) => f.options.map((o) => o.id)));

    // Act
    for (const d of docs as Doc[]) {
      for (const key of Object.keys(d.facets)) {
        const facet = facetById.get(key);
        if (!facet) wrong.push(`${d._id}: facets.${key} is not a facet`);
        else if (facet.source !== "tag") wrong.push(`${d._id}: facets.${key} is derived from hours`);
      }
      for (const key of Object.keys(d.orderByOption)) {
        if (!optionIds.has(key)) wrong.push(`${d._id}: orderByOption.${key} is not an option`);
      }
    }

    // Assert
    expect(wrong).toEqual([]);
  });
});

describe("parsePlacesFile — list facet keys", () => {
  it("defaults both to stated emptiness, so an import clears a removed tag", () => {
    // Act
    const { docs } = parse();

    // Assert
    expect(docs[0].facets).toEqual({});
    expect(docs[0].orderByOption).toEqual({});
  });

  it("keeps authored tags and per-option orders", () => {
    // Act
    const { docs, errors } = parse({}, { facets: { org: ["council"] }, orderByOption: { day1: 3, day2: 11 } });

    // Assert
    expect(errors).toEqual([]);
    expect(docs[0].facets).toEqual({ org: ["council"] });
    expect(docs[0].orderByOption).toEqual({ day1: 3, day2: 11 });
  });

  it("rejects a bare string where a list of option ids belongs", () => {
    // Act & Assert
    expect(soleError(parse({}, { facets: { org: "council" } }))).toMatch(
      /facets\.org must be a non-empty array of option ids/,
    );
  });

  it("rejects an empty or repeated tag list", () => {
    // Act & Assert
    expect(soleError(parse({}, { facets: { org: [] } }))).toMatch(/non-empty array/);
    expect(soleError(parse({}, { facets: { org: ["club", "club"] } }))).toMatch(/repeats an option id/);
  });

  it("rejects a non-numeric per-option order rather than coercing it", () => {
    // Act & Assert
    expect(soleError(parse({}, { orderByOption: { day1: "3" } }))).toMatch(
      /orderByOption\.day1 must be a finite number/,
    );
  });
});
