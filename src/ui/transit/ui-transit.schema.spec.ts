import fs from "fs";
import path from "path";
import { storedTransitLayout, transitLayoutFile } from "./ui-transit.schema";

const LINK = {
  kind: "link",
  id: "taxi-share",
  title: { ko: "택시 합승", en: "Taxi share" },
  icon: { type: "taxi", color: "FFB300", text: { ko: "택시", en: "Taxi" } },
  actionType: "miniapp",
  actionValue: "inja",
};

const GROUP = {
  kind: "group",
  id: "commute-stations",
  title: { ko: "통학버스 정류장 지하철", en: "Subway at shuttle stops" },
  subtitle: { ko: "정자 · 잠실" },
  icon: { type: "subway", color: "8B95A1", text: { ko: "환승" } },
  initialState: "collapsed",
  visibleWith: { kind: "bus", groupId: "commute" },
  items: [{ kind: "subway", stationId: "jeongja" }, { kind: "bus", groupId: "fasttrack" }, { ...LINK, id: "commute-map" }],
};

function section(id: string, items: unknown[]): Record<string, unknown> {
  return { type: "item_list", id, title: { ko: "캠퍼스", en: "Campus" }, items };
}

function layout(...sections: Record<string, unknown>[]): Record<string, unknown> {
  return { version: 1, sections };
}

const WELL_FORMED = layout(
  section("campus", [{ kind: "bus", groupId: "campus" }, LINK]),
  section("hssc", [{ kind: "bus", groupId: "hssc" }, { kind: "subway", stationId: "hyehwa" }]),
  section("nsc", [{ kind: "bus", groupId: "commute" }, GROUP]),
);

function groupWithout(field: keyof typeof GROUP): Record<string, unknown> {
  const rest: Record<string, unknown> = { ...GROUP };
  delete rest[field];
  return rest;
}

describe("transitLayoutFile", () => {
  it("parses a layout of every item kind", () => {
    expect(transitLayoutFile.safeParse(WELL_FORMED).success).toBe(true);
  });

  it("parses a link with a subtitle", () => {
    const withSubtitle = layout(section("campus", [{ ...LINK, subtitle: { ko: "인사캠 ↔ 자과캠" } }]));

    expect(transitLayoutFile.safeParse(withSubtitle).success).toBe(true);
  });

  it("parses a section with no title", () => {
    const untitled = section("campus", [LINK]);
    delete untitled.title;

    expect(transitLayoutFile.safeParse(layout(untitled)).success).toBe(true);
  });

  it("parses a group with no subtitle and no visibleWith, its initial state expanded", () => {
    const bare = { ...groupWithout("subtitle"), visibleWith: undefined, initialState: "expanded" };

    expect(transitLayoutFile.safeParse(layout(section("nsc", [bare]))).success).toBe(true);
  });

  it("Nested group: refuses a group inside a group, naming the inner group's path", () => {
    const nested = { ...GROUP, items: [{ ...GROUP, id: "inner" }] };

    const parsed = transitLayoutFile.safeParse(layout(section("nsc", [{ kind: "bus", groupId: "commute" }, nested])));

    expect(parsed.error?.issues).toEqual([
      expect.objectContaining({ path: ["sections", 0, "items", 1, "items", 0, "kind"], message: "a group holds only bus, subway or link items" }),
    ]);
  });

  it("Missing initial state: refuses a group with no initialState, naming the group's path", () => {
    const parsed = transitLayoutFile.safeParse(layout(section("nsc", [groupWithout("initialState")])));

    expect(parsed.error?.issues).toEqual([expect.objectContaining({ path: ["sections", 0, "items", 0, "initialState"] })]);
  });

  it.each<[string, Record<string, unknown>]>([
    ["an unknown key", { ...GROUP, action: { actionType: "route", actionValue: "/subway" } }],
    ["no icon", groupWithout("icon")],
    ["no title", groupWithout("title")],
    ["no child", { ...GROUP, items: [] }],
    ["an initial state other than collapsed or expanded", { ...GROUP, initialState: "peek" }],
    ["an id that is not a slug", { ...GROUP, id: "group:commute" }],
    ["a visibleWith that names no bus group", { ...GROUP, visibleWith: { kind: "subway", stationId: "jeongja" } }],
    ["an unknown key in visibleWith", { ...GROUP, visibleWith: { kind: "bus", groupId: "commute", until: "2026-12-18" } }],
  ])("refuses a group with %s", (_label, group) => {
    expect(transitLayoutFile.safeParse(layout(section("nsc", [group]))).success).toBe(false);
  });

  it("Station placed twice: refuses a station at the top of a section and inside a group, naming its item id", () => {
    const twice = layout(section("nsc", [{ kind: "subway", stationId: "gangnam" }, { ...GROUP, items: [{ kind: "subway", stationId: "gangnam" }] }]));

    const parsed = transitLayoutFile.safeParse(twice);

    expect(parsed.error?.issues).toEqual([
      expect.objectContaining({ path: ["sections", 0, "items", 1, "items", 0], message: 'item "subway:gangnam" is placed more than once' }),
    ]);
  });

  it.each<[string, Record<string, unknown>, string]>([
    ["a bus group in two groups", layout(section("nsc", [GROUP, { ...GROUP, id: "other", items: [{ kind: "bus", groupId: "fasttrack" }] }])), "bus:fasttrack"],
    ["a group id used twice", layout(section("nsc", [GROUP]), section("hssc", [{ ...GROUP, items: [{ kind: "bus", groupId: "hssc" }] }])), "group:commute-stations"],
  ])("refuses %s, naming its item id", (_label, raw, itemId) => {
    const parsed = transitLayoutFile.safeParse(raw);

    expect(parsed.error?.issues.map((issue) => issue.message)).toEqual([`item "${itemId}" is placed more than once`]);
  });

  it("keeps a group's id apart from a link written with the same slug", () => {
    const sameSlug = layout(section("nsc", [{ ...LINK, id: "commute-stations" }, { ...GROUP, items: [{ kind: "bus", groupId: "commute" }] }]));

    expect(transitLayoutFile.safeParse(sameSlug).success).toBe(true);
  });

  it.each(Object.keys(transitLayoutFile.shape))("refuses a layout without its %s", (field) => {
    const rest: Record<string, unknown> = { ...WELL_FORMED };
    delete rest[field];

    expect(transitLayoutFile.safeParse(rest).success).toBe(false);
  });

  it.each<[string, Record<string, unknown>]>([
    ["an empty section", layout(section("campus", []))],
    ["a section id used twice", layout(section("campus", [LINK]), section("campus", [{ kind: "bus", groupId: "hssc" }]))],
    ["a bus group placed twice", layout(section("campus", [{ kind: "bus", groupId: "hssc" }]), section("hssc", [{ kind: "bus", groupId: "hssc" }]))],
    ["a station placed twice", layout(section("campus", [{ kind: "subway", stationId: "hyehwa" }, { kind: "subway", stationId: "hyehwa" }]))],
    ["a link id used twice", layout(section("campus", [LINK, LINK]))],
    ["an unknown item kind", layout(section("campus", [{ kind: "taxi", id: "taxi" }]))],
    ["an unknown section type", layout({ ...section("campus", [LINK]), type: "route_card" })],
    ["a version other than 1", { ...WELL_FORMED, version: 2 }],
    ["an unknown root key", { ...WELL_FORMED, extra: 1 }],
    ["an extra key on a bus item", layout(section("campus", [{ kind: "bus", groupId: "hssc", title: { ko: "셔틀" } }]))],
    ["a section id that is not a slug", layout(section("Campus Tab", [LINK]))],
    ["a link id that is not a slug", layout(section("campus", [{ ...LINK, id: "bus:hssc" }]))],
    ["a link with no title", layout(section("campus", [{ ...LINK, title: undefined }]))],
    ["a link icon color with a #", layout(section("campus", [{ ...LINK, icon: { ...LINK.icon, color: "#FFB300" } }]))],
  ])("refuses %s", (_label, raw) => {
    expect(transitLayoutFile.safeParse(raw).success).toBe(false);
  });

  it("names where an item id repeats", () => {
    const twice = layout(section("campus", [{ kind: "bus", groupId: "hssc" }]), section("hssc", [{ kind: "bus", groupId: "hssc" }]));

    const parsed = transitLayoutFile.safeParse(twice);

    expect(parsed.error?.issues).toEqual([
      expect.objectContaining({ path: ["sections", 1, "items", 0], message: 'item "bus:hssc" is placed more than once' }),
    ]);
  });
});

describe("storedTransitLayout", () => {
  const FIXTURE = path.join(__dirname, "../../../__tests__/nest/ui/fixtures/transit-layout.dataset.json");

  function storedDocument(): Record<string, unknown> {
    const data = JSON.parse(fs.readFileSync(FIXTURE, "utf8")) as Record<string, unknown>;
    delete data._about;
    return { _id: "transit-layout", revision: 2, data, updatedAt: new Date("2026-10-19T03:00:00.000Z"), updatedBy: "alice@example.com" };
  }

  it("parses a stored transit-layout document", () => {
    const parsed = storedTransitLayout.safeParse(storedDocument());

    expect(parsed.success).toBe(true);
    expect(parsed.data?.revision).toBe(2);
  });

  it.each(["revision", "data"])("refuses a stored document without its %s", (field) => {
    const rest = storedDocument();
    delete rest[field];

    expect(storedTransitLayout.safeParse(rest).success).toBe(false);
  });

  it.each([0, -1, 1.5, "3"])("refuses a revision of %p", (revision) => {
    expect(storedTransitLayout.safeParse({ ...storedDocument(), revision }).success).toBe(false);
  });

  it("refuses stored data the layout schema refuses", () => {
    const stored = storedDocument();
    const data = { ...(stored.data as Record<string, unknown>), extra: 1 };

    expect(storedTransitLayout.safeParse({ ...stored, data }).success).toBe(false);
  });
});

describe("transitLayoutFile campus tag", () => {
  it("parses a section tagged hssc, one tagged nsc and one with no tag", () => {
    const tagged = layout(
      section("campus", [{ kind: "bus", groupId: "campus" }]),
      { ...section("hssc", [{ kind: "bus", groupId: "hssc" }]), campus: "hssc" },
      { ...section("nsc", [{ kind: "bus", groupId: "commute" }]), campus: "nsc" },
    );

    const parsed = transitLayoutFile.safeParse(tagged);

    expect(parsed.success).toBe(true);
    expect(parsed.data?.sections.map((parsedSection) => parsedSection.campus)).toEqual([undefined, "hssc", "nsc"]);
  });

  it.each<[string, unknown]>([
    ["both", "both"],
    ["an upper-case campus", "HSSC"],
    ["null", null],
  ])("refuses a section tagged %s, naming its campus", (_label, campus) => {
    const tagged = layout({ ...section("hssc", [{ kind: "bus", groupId: "hssc" }]), campus });

    const parsed = transitLayoutFile.safeParse(tagged);

    expect(parsed.error?.issues.map((issue) => issue.path)).toEqual([["sections", 0, "campus"]]);
  });
});

describe("transitLayoutFile bus item mark", () => {
  const MARK = { ko: "오늘은 운행하지 않습니다", en: "No service today" };

  it("parses a bus item with a localized mark, at the top of a section and inside a group, and keeps the mark", () => {
    const marked = layout(
      section("campus", [{ kind: "bus", groupId: "campus", mark: MARK }]),
      section("nsc", [{ kind: "bus", groupId: "commute" }, { ...GROUP, items: [{ kind: "bus", groupId: "fasttrack", mark: { ko: "임시 운휴" } }] }]),
    );

    const parsed = transitLayoutFile.safeParse(marked);

    expect(parsed.success).toBe(true);
    expect(parsed.data?.sections[0]?.items[0]).toEqual({ kind: "bus", groupId: "campus", mark: MARK });
    expect(parsed.data?.sections[1]?.items.map((item) => item.kind === "group" && item.items[0])).toEqual([false, { kind: "bus", groupId: "fasttrack", mark: { ko: "임시 운휴" } }]);
  });

  it("refuses a mark on a group's visibleWith, which names a bus group and places no row", () => {
    const marked = layout(section("nsc", [{ ...GROUP, visibleWith: { kind: "bus", groupId: "commute", mark: MARK } }]));

    const parsed = transitLayoutFile.safeParse(marked);

    expect(parsed.error?.issues).toEqual([
      expect.objectContaining({ code: "unrecognized_keys", keys: ["mark"], path: ["sections", 0, "items", 0, "visibleWith"] }),
    ]);
  });

  it.each<[string, unknown]>([
    ["a plain string", "오늘은 운행하지 않습니다"],
    ["null", null],
    ["an object with no ko", { en: "No service today" }],
    ["an object with a blank ko", { ko: "  " }],
    ["an object with a key that is no language", { ko: "임시 운휴", fr: "Fermé" }],
  ])("refuses a mark that is %s, in the mark itself", (_label, mark) => {
    const parsed = transitLayoutFile.safeParse(layout(section("campus", [{ kind: "bus", groupId: "campus", mark }])));

    const marked = parsed.error?.issues.map((issue) => issue.path.slice(0, 5).join("."));
    expect([...new Set(marked)]).toEqual(["sections.0.items.0.mark"]);
  });

  it.each<[string, Record<string, unknown>]>([
    ["subway", { kind: "subway", stationId: "hyehwa", mark: MARK }],
    ["link", { ...LINK, mark: MARK }],
  ])("refuses a mark on a %s item, which has no mark to draw", (_label, item) => {
    const parsed = transitLayoutFile.safeParse(layout(section("campus", [item])));

    expect(parsed.error?.issues).toEqual([expect.objectContaining({ code: "unrecognized_keys", keys: ["mark"], path: ["sections", 0, "items", 0] })]);
  });
});
