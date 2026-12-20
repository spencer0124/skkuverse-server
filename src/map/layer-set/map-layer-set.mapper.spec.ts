import { fixtureLayerSet } from "../../../__tests__/helpers/map/layer-sets-fixture";
import { BASE_LAYERS } from "../map.constants";
import { BASE_CHIPS, EVENT_LAYER_STYLE, EVENT_SHAPE_STYLE } from "./map-layer-set.constants";
import { assertValidChipSpecs, validateChipSpecs } from "./map-layer-set.rules";
import { eventChipSpecs, eventLayerSpecs, resetChip } from "./map-layer-set.mapper";
import type { LayerSet } from "./map-layer-set.schema";

const CONFIG = fixtureLayerSet();

const CATALOGUE = [...BASE_LAYERS, ...eventLayerSpecs(CONFIG)];
const SERVED = [...BASE_CHIPS, ...eventChipSpecs(CONFIG)];

describe("eventLayerSpecs", () => {
  it("serves every festival layer as user-configurable, on the event endpoint, in the layer set's chip group", () => {
    const specs = eventLayerSpecs(CONFIG);

    expect(specs.map((s) => s.id)).toEqual(CONFIG.layers.map((l) => l.id));
    expect(specs.every((s) => s.userConfigurable && s.endpoint === "/map/overlays/event" && s.chipGroupId === "eskara-2026")).toBe(true);
  });

  it("copies a scheduled window rather than sharing the config's", () => {
    const scheduled = CONFIG.layers.findIndex((l) => l.defaultVisibleWhen.kind === "scheduled");

    const served = eventLayerSpecs(CONFIG)[scheduled]?.defaultVisibleWhen;

    expect(served).toEqual(CONFIG.layers[scheduled]?.defaultVisibleWhen);
    expect(served).not.toBe(CONFIG.layers[scheduled]?.defaultVisibleWhen);
  });
});

describe("the event styles eventLayerSpecs stamps on every festival layer", () => {
  it("draw no outline and send no shape", () => {
    expect(EVENT_SHAPE_STYLE.outlineWidth).toBe(0);
    expect(Object.keys(EVENT_LAYER_STYLE)).not.toContain("shape");
    expect(Object.keys(EVENT_SHAPE_STYLE)).not.toContain("shape");
  });
});

describe("resetChip and eventChipSpecs", () => {
  it("puts the synthesised reset chip first, scoped to the layers that come on by themselves", () => {
    const [first, ...authored] = eventChipSpecs(CONFIG);

    expect(first).toEqual(resetChip(CONFIG));
    expect(first?.isReset).toBe(true);
    expect(authored.map((c) => c.id)).toEqual(CONFIG.chips.map((c) => c.id));
  });

  it("names a single-layer chip after its layer when it has no label of its own", () => {
    const chip = CONFIG.chips.find((c) => c.layerIds.length === 1 && c.label === undefined);

    const spec = eventChipSpecs(CONFIG).find((c) => c.id === chip?.id);

    expect(spec?.label).toEqual(CONFIG.layers.find((l) => l.id === chip?.layerIds[0])?.label);
  });
});

describe("chip lists", () => {
  it("ships at least one festival chip", () => {
    expect(eventChipSpecs(CONFIG).length).toBeGreaterThan(0);
  });

  it("serves the four permanent link chips off-season, in the row's order", () => {
    expect(BASE_CHIPS).toEqual([
      {
        id: "building_map",
        emoji: "🏢",
        label: { ko: "건물지도", en: "Building Map", zh: "建筑地图" },
        action: { kind: "link", actionType: "route", actionValue: "/map/hssc" },
        isReset: false,
        list: null,
        tabs: ["map", "transit"],
      },
      {
        id: "building_code",
        emoji: "🔢",
        label: { ko: "건물코드", en: "Building Code", zh: "建筑编号" },
        action: { kind: "link", actionType: "route", actionValue: "/search" },
        isReset: false,
        list: null,
        tabs: [],
      },
      {
        id: "lost_found",
        emoji: "🧳",
        label: { ko: "분실물", en: "Lost & Found", zh: "失物招领" },
        action: { kind: "link", actionType: "webview", actionValue: "/skku/lostandfound" },
        isReset: false,
        list: null,
        tabs: ["map", "transit"],
      },
      {
        id: "inquiry",
        emoji: "💬",
        label: { ko: "문의하기", en: "Inquiry", zh: "咨询" },
        action: { kind: "link", actionType: "external", actionValue: "https://pf.kakao.com/_cjxexdG/chat" },
        isReset: false,
        list: null,
        tabs: ["map", "transit"],
      },
    ]);
  });

  it("has no duplicate chip id across the served row", () => {
    const ids = SERVED.map((chip) => chip.id);

    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe("the reset chip", () => {
  it("comes first, and carries the festival's own name and emoji", () => {
    const [first] = eventChipSpecs(CONFIG);

    expect(first).toEqual(resetChip(CONFIG));
    expect(first!.id).toBe("eskara-2026_all");
    expect(first!.emoji).toBe(CONFIG.emoji);
    expect(first!.label).toEqual(CONFIG.name);
  });

  it("scopes itself to the layers that come on by themselves", () => {
    const all = resetChip(CONFIG);

    if (all.action.kind !== "focus") throw new Error("expected a focus chip");
    const expected = CONFIG.layers
      .filter((l) => l.defaultVisibleWhen.kind !== "never")
      .map((l) => l.id);
    expect([...all.action.layerIds].sort()).toEqual([...expected].sort());

    const optIn = CONFIG.layers.find((l) => l.defaultVisibleWhen.kind === "never");
    expect(optIn).toBeDefined();
    expect(all.action.layerIds).not.toContain(optIn!.id);
  });

  it("is the one chip that says outright it is a reset", () => {
    expect(resetChip(CONFIG).isReset).toBe(true);

    const authored = eventChipSpecs(CONFIG).slice(1);
    expect(authored.length).toBeGreaterThan(0);
    expect(authored.every((chip) => chip.isReset === false)).toBe(true);
  });

  it("is a fresh object per call — the config is shared across requests", () => {
    const a = resetChip(CONFIG);
    const b = resetChip(CONFIG);

    expect(a).toEqual(b);
    expect(a).not.toBe(b);
    if (a.action.kind !== "focus" || b.action.kind !== "focus") throw new Error("focus");
    expect(a.action.camera).not.toBe(CONFIG.camera);
    expect(a.action.layerIds).not.toBe(b.action.layerIds);
  });
});

describe("authored chips", () => {
  it("inherit the label of their one layer when none is authored", () => {
    const unlabelled: LayerSet = {
      ...CONFIG,
      chips: [{ id: "x", emoji: "🍻", layerIds: ["eskara26_bar"] }],
    };
    const spec = eventChipSpecs(unlabelled).find((c) => c.id === "x")!;

    const layer = CONFIG.layers.find((l) => l.id === "eskara26_bar")!;
    expect(spec.label).toEqual(layer.label);
    expect(spec.label).not.toBe(layer.label);
  });

  it("keep an authored label over the layer's", () => {
    const withLabel: LayerSet = {
      ...CONFIG,
      chips: [{ id: "x", emoji: "🍻", layerIds: ["eskara26_bar"], label: { ko: "야간 주점" } }],
    };
    const spec = eventChipSpecs(withLabel).find((c) => c.id === "x")!;

    expect(spec.label).toEqual({ ko: "야간 주점" });
  });

  it("each fly to their own camera, or the config's when they author none", () => {
    const authoredById = new Map(CONFIG.chips.map((c) => [c.id, c]));

    for (const chip of eventChipSpecs(CONFIG)) {
      if (chip.action.kind !== "focus") throw new Error("expected focus");
      const authored = authoredById.get(chip.id);
      expect(chip.action.camera).toEqual(authored?.camera ?? CONFIG.camera);
    }
  });

  it("fall back to the config's camera when a chip authors none", () => {
    const bare: LayerSet = {
      ...CONFIG,
      chips: [{ id: "x", emoji: "🍻", layerIds: ["eskara26_bar"] }],
    };
    const spec = eventChipSpecs(bare).find((c) => c.id === "x")!;

    if (spec.action.kind !== "focus") throw new Error("expected focus");
    expect(spec.action.camera).toEqual(CONFIG.camera);
    expect(spec.action.camera).not.toBe(CONFIG.camera);
  });

  it("copy an authored camera rather than hand it out by reference", () => {
    const withCamera: LayerSet = {
      ...CONFIG,
      chips: [
        {
          id: "x",
          emoji: "🍻",
          layerIds: ["eskara26_bar"],
          camera: { ...CONFIG.camera, zoom: 15 },
        },
      ],
    };
    const authored = withCamera.chips[0]!.camera!;

    const spec = eventChipSpecs(withCamera).find((c) => c.id === "x")!;

    if (spec.action.kind !== "focus") throw new Error("expected focus");
    expect(spec.action.camera).toEqual(authored);
    expect(spec.action.camera).not.toBe(authored);
  });
});

describe("the served chip row", () => {
  it("passes the chip rules: validateChipSpecs reports nothing", () => {
    expect(validateChipSpecs(SERVED, CATALOGUE)).toEqual([]);
  });

  it("passes assertValidChipSpecs, which the boot path runs", () => {
    expect(() => assertValidChipSpecs(SERVED, CATALOGUE)).not.toThrow();
  });
});
