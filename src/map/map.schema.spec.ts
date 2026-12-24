import { liveActivation, overlayPlaceDoc, sheetPlaceDoc } from "./map.schema";

type Row = Record<string, unknown>;

const THREE_POSITION_RING = { type: "Polygon", coordinates: [[[126.97, 37.29], [126.971, 37.29], [126.97, 37.29]]] };
const POINT = { type: "Point", coordinates: [126.97175, 37.29445] };
const STORED: Row = {
  _id: "eskara-2026-booth-01",
  campus: "nsc",
  category: "booth",
  location: POINT,
  title: { ko: "우끼끼친" },
  subtitle: null,
  hours: [{ startAt: new Date("2026-10-01T09:00:00Z"), endAt: null, label: { ko: "늦게까지" } }],
  fields: [{ label: { ko: "운영" }, value: { ko: "학생회" } }],
  actions: [],
  order: 1,
  facets: { org: ["council"] },
  orderByOption: { day1: 2 },
  detail: { kind: "booth", blocks: "not checked here", actions: [] },
};

const UNRENDERABLE: Array<[string, Row]> = [
  ["no title", { ...STORED, title: undefined }],
  ["a title that is not text", { ...STORED, title: "우끼끼친" }],
  ["a title blank in every language", { ...STORED, title: { ko: " ", en: "" } }],
  ["no location", { ...STORED, location: undefined }],
  ["a geometry no renderer draws", { ...STORED, location: { type: "MultiPoint", coordinates: [[126.97, 37.29]] } }],
  ["a point with one coordinate", { ...STORED, location: { type: "Point", coordinates: [126.97] } }],
  ["a ring too short to close", { ...STORED, location: THREE_POSITION_RING }],
  ["no hours", { ...STORED, hours: undefined }],
  ["hours that are not a list", { ...STORED, hours: "always" }],
  ["a window without a start", { ...STORED, hours: [{ endAt: null }] }],
  ["a start that is not a Date", { ...STORED, hours: [{ startAt: "2026-10-01", endAt: null }] }],
  ["an invalid Date", { ...STORED, hours: [{ startAt: new Date("x"), endAt: null }] }],
  ["an end that is not an instant", { ...STORED, hours: [{ startAt: new Date("2026-10-01T09:00:00Z"), endAt: "late" }] }],
  ["a window without an end", { ...STORED, hours: [{ startAt: new Date("2026-10-01T09:00:00Z") }] }],
  ["no fields", { ...STORED, fields: undefined }],
  ["fields that are not a list", { ...STORED, fields: null }],
  ["no actions", { ...STORED, actions: undefined }],
  ["actions that are not a list", { ...STORED, actions: "none" }],
  ["a window label that is not text", { ...STORED, hours: [{ startAt: new Date("2026-10-01T09:00:00Z"), endAt: null, label: "늦게까지" }] }],
  ["no id", { ...STORED, _id: undefined }],
  ["an id that is not text", { ...STORED, _id: 7 }],
  ["no category", { ...STORED, category: undefined }],
  ["a category that is not text", { ...STORED, category: 7 }],
];

describe("overlayPlaceDoc and sheetPlaceDoc", () => {
  it.each(UNRENDERABLE)("both refuse %s", (_case, doc) => {
    expect(overlayPlaceDoc.safeParse(doc).success).toBe(false);
    expect(sheetPlaceDoc.safeParse(doc).success).toBe(false);
  });

  it("keep a renderable place as stored: the geometry, the detail and the keys the schema does not name", () => {
    const overlay = overlayPlaceDoc.parse(STORED);
    const sheet = sheetPlaceDoc.parse(STORED);

    expect(overlay).toEqual(STORED);
    expect(sheet).toEqual(STORED);
    expect(overlay.location).toBe(POINT);
  });

  it.each([
    ["no subtitle, facets or orderByOption", { ...STORED, subtitle: undefined, facets: undefined, orderByOption: undefined }],
    ["a null subtitle and a window label", { ...STORED, subtitle: null, hours: [{ startAt: new Date("2026-10-01T09:00:00Z"), endAt: null, label: null }] }],
    ["a button that is not an object", { ...STORED, actions: [7] }],
    ["a field whose label and value are not text", { ...STORED, fields: [{ label: "운영", value: 7 }] }],
    ["an empty window list, meaning always open", { ...STORED, hours: [] }],
    ["an open-ended window and a title only in Chinese", { ...STORED, title: { ko: "", zh: "摊位" }, hours: [{ startAt: new Date(), endAt: null }] }],
  ])("accept a renderable place with %s, as before", (_case, doc) => {
    expect(overlayPlaceDoc.safeParse(doc).success).toBe(true);
    expect(sheetPlaceDoc.safeParse(doc).success).toBe(true);
  });
});

const OVERLAY_ONLY_UNREADABLE: Array<[string, Row]> = [
  ["no campus", { ...STORED, campus: undefined }],
  ["a campus that is not served", { ...STORED, campus: "seoul" }],
  ["no order", { ...STORED, order: undefined }],
  ["an order that is not a number", { ...STORED, order: "1" }],
  ["an order that is not a finite number", { ...STORED, order: Number.NaN }],
  ["a subtitle that is not text", { ...STORED, subtitle: "우끼끼" }],
  ["a subtitle without a Korean text", { ...STORED, subtitle: { en: "Uggigi" } }],
  ["facets that are not a record", { ...STORED, facets: "council" }],
  ["a facet whose options are not a list", { ...STORED, facets: { org: "council" } }],
  ["a facet option that is not text", { ...STORED, facets: { org: [1] } }],
  ["orderByOption that is not a record", { ...STORED, orderByOption: "day1" }],
  ["an orderByOption value that is not a number", { ...STORED, orderByOption: { day1: "2" } }],
];

describe("overlayPlaceDoc refuses a field its mapper serves unchecked", () => {
  it.each(OVERLAY_ONLY_UNREADABLE)("refuses %s, which the sheet read still accepts: it serves none of them", (_case, doc) => {
    expect(overlayPlaceDoc.safeParse(doc).success).toBe(false);
    expect(sheetPlaceDoc.safeParse(doc).success).toBe(true);
  });
});

const UNDRAWABLE: Array<[string, Row]> = [
  ["a field that is null", { ...STORED, fields: [null] }],
  ["a field that is not an object", { ...STORED, fields: [7] }],
  ["a field with no label or value", { ...STORED, fields: [{}] }],
  ["a field with no value", { ...STORED, fields: [{ label: { ko: "운영" } }] }],
  ["a field whose label is null", { ...STORED, fields: [{ label: null, value: { ko: "학생회" } }] }],
  ["a button that is null", { ...STORED, actions: [null] }],
];

describe("overlayPlaceDoc", () => {
  it.each(UNDRAWABLE)("refuses %s, which the sheet read still accepts: it draws neither", (_case, doc) => {
    expect(overlayPlaceDoc.safeParse(doc).success).toBe(false);
    expect(sheetPlaceDoc.safeParse(doc).success).toBe(true);
  });
});

describe("liveActivation", () => {
  it("reads the id and the end, an absent end as none", () => {
    const until = new Date("2026-10-03T00:00:00Z");

    expect(liveActivation.parse({ _id: "eskara-2026", activeUntil: until })).toEqual({ _id: "eskara-2026", activeUntil: until });
    expect(liveActivation.parse({ _id: "eskara-2026", activeUntil: null })).toEqual({ _id: "eskara-2026", activeUntil: null });
    expect(liveActivation.parse({ _id: "eskara-2026" })).toEqual({ _id: "eskara-2026", activeUntil: null });
  });

  it.each([
    ["an id that is not a layer set id", { _id: 7, activeUntil: null }],
    ["an end that is not a Date", { _id: "eskara-2026", activeUntil: "2026-10-03" }],
  ])("refuses %s", (_case, doc) => {
    expect(liveActivation.safeParse(doc).success).toBe(false);
  });
});
