/**
 * The day map from each notice's entries on the day: an entry is listed under each building one of its places opens a
 * sheet of, with only its places there, in the notice's order, and the whole occurrence that touches the day; a place
 * with no sheet is left out, and an entry left with none; a notice names its source, article, title and department, a
 * department stored as "" or left out reading as null.
 */
import { ObjectId } from "mongodb";
import type { ScheduleDayEntry } from "../../schedule/notices-schedule.types";
import type { SkkuId } from "../../../building/building.types";
import { toDayNotice, toPlacesDay } from "./notices-v2-places.mapper";
import type { PlacedNotice } from "./notices-v2-places.types";

const DATE = "2026-12-01";
const sheet = (skkuId: number, name: string) => ({ skkuId: skkuId as SkkuId, name, code: null, campus: "hssc" as const });
const served = (text: string, skkuId: number) => ({ text, name: text, mapTarget: { skkuId, spaceCd: null } });
const NOTICE: PlacedNotice = { notice: { sourceId: "skku-notice02", articleNo: 1, title: "공지", department: null }, items: [] };

const entry = (id: string, places: ScheduleDayEntry["places"]): ScheduleDayEntry => ({ id, title: id, status: "scheduled", occurrence: { start: { date: "2026-11-30" }, end: { date: "2026-12-02" } }, places });

describe("toPlacesDay", () => {
  it("lists an entry under each building its places open, with its places there in the notice's order and its whole occurrence", () => {
    // Arrange
    const places = [
      { place: served("경영관 1", 12), sheet: sheet(12, "경영관") },
      { place: served("법학관", 3), sheet: sheet(3, "법학관") },
      { place: served("경영관 2", 12), sheet: sheet(12, "경영관") },
    ];

    // Act
    const day = toPlacesDay(DATE, [NOTICE], [[entry("i1", places)]]);

    // Assert
    expect(day).toEqual({
      date: DATE,
      buildings: [
        { building: { skkuId: 12, name: "경영관", code: null, campus: "hssc" }, items: [{ notice: NOTICE.notice, itemId: "i1", title: "i1", status: "scheduled", start: { date: "2026-11-30" }, end: { date: "2026-12-02" }, places: [served("경영관 1", 12), served("경영관 2", 12)] }] },
        { building: { skkuId: 3, name: "법학관", code: null, campus: "hssc" }, items: [{ notice: NOTICE.notice, itemId: "i1", title: "i1", status: "scheduled", start: { date: "2026-11-30" }, end: { date: "2026-12-02" }, places: [served("법학관", 3)] }] },
      ],
    });
  });

  it("leaves out a place with no sheet, an entry with none left, and answers no building for a day with none", () => {
    // Arrange
    const sheetless = [{ place: { text: "국회도서관", name: null, mapTarget: null }, sheet: null }];
    const mixed = [...sheetless, { place: served("경영관", 12), sheet: sheet(12, "경영관") }];

    // Act
    const day = toPlacesDay(DATE, [NOTICE, NOTICE], [[entry("i1", sheetless), entry("i2", [])], [entry("i3", mixed)]]);
    const empty = toPlacesDay(DATE, [NOTICE], [[]]);

    // Assert
    expect(day.buildings.map(({ items }) => items.map((item) => [item.itemId, item.places.map((place) => place.text)]))).toEqual([[["i3", ["경영관"]]]]);
    expect(empty).toEqual({ date: DATE, buildings: [] });
  });
});

describe("toDayNotice", () => {
  it.each([
    ["a department", "경력개발팀", "경력개발팀"],
    ["an empty department", "", null],
    ["no department", undefined, null],
  ])("names a notice by its source, article and title, with %s", (_case, department, expected) => {
    // Arrange
    const row = { _id: new ObjectId("66a1b2c3d4e5f6a7b8c9d0e1"), sourceId: "skku-notice05", articleNo: 142201, title: "채용설명회 안내", department, schedule: {} };

    // Act & Assert
    expect(toDayNotice(row)).toEqual({ sourceId: "skku-notice05", articleNo: 142201, title: "채용설명회 안내", department: expected });
  });
});
