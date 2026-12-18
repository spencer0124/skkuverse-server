/**
 * The places map from each notice's entries in a window: an entry is listed under each building one of its places
 * opens a sheet of, with only its places there, in the notice's order, and every occurrence that touches the window; a
 * place with no sheet is left out, and an entry left with none; entries of different notices that announce one event
 * fold into the first, which lists the others in `foldedNotices`, and a building ranks by the entries left after the
 * fold; a notice names its source, article, title and department, a department stored as "" or left out reading as null.
 */
import { ObjectId } from "mongodb";
import type { SkkuId } from "../../../building/building.types";
import type { ScheduleWindowEntry } from "../../schedule/notices-schedule.types";
import { toPlacesNotice, toPlacesWindow } from "./notices-v2-places.mapper";
import type { PlacedNotice } from "./notices-v2-places.types";

const WINDOW = { from: "2026-12-01", to: "2026-12-07" };
const sheet = (skkuId: number, name: string) => ({ skkuId: skkuId as SkkuId, name, code: null, campus: "hssc" as const });
const served = (text: string, skkuId: number) => ({ text, name: text, mapTarget: { skkuId, spaceCd: null } });
const NOTICE: PlacedNotice = { notice: { sourceId: "skku-notice02", articleNo: 1, title: "공지", department: null }, items: [] };
const OCCURRENCES = [{ start: { date: "2026-12-01", time: "10:00" } }, { start: { date: "2026-12-03", time: "10:00" } }];

const entry = (id: string, places: ScheduleWindowEntry["places"]): ScheduleWindowEntry => ({ id, title: id, status: "scheduled", occurrences: OCCURRENCES, places });

describe("toPlacesWindow", () => {
  it("lists an entry under each building its places open, with its places there in the notice's order and every occurrence", () => {
    // Arrange
    const places = [
      { place: served("경영관 1", 12), sheet: sheet(12, "경영관") },
      { place: served("법학관", 3), sheet: sheet(3, "법학관") },
      { place: served("경영관 2", 12), sheet: sheet(12, "경영관") },
    ];

    // Act
    const window = toPlacesWindow(WINDOW, [NOTICE], [[entry("i1", places)]]);

    // Assert
    expect(window).toEqual({
      from: "2026-12-01",
      to: "2026-12-07",
      buildings: [
        { building: { skkuId: 12, name: "경영관", code: null, campus: "hssc" }, items: [{ notice: NOTICE.notice, itemId: "i1", title: "i1", status: "scheduled", places: [served("경영관 1", 12), served("경영관 2", 12)], occurrences: OCCURRENCES, foldedNotices: [] }] },
        { building: { skkuId: 3, name: "법학관", code: null, campus: "hssc" }, items: [{ notice: NOTICE.notice, itemId: "i1", title: "i1", status: "scheduled", places: [served("법학관", 3)], occurrences: OCCURRENCES, foldedNotices: [] }] },
      ],
    });
  });

  it("lists an event once when notices announce it, as the first posted, ranks a building by the entries left, and names the folded notices under it", () => {
    // Arrange
    const notice = (articleNo: number, sourceId: string): PlacedNotice => ({ notice: { sourceId, articleNo, title: `공지 ${articleNo}`, department: null }, items: [] });
    const notices = [notice(1, "skku-notice05"), notice(2, "cse-undergrad"), notice(3, "skku-notice02"), notice(4, "skku-notice02")];
    const business = [{ place: served("경영관", 12), sheet: sheet(12, "경영관") }];
    const law = [{ place: served("법학관", 3), sheet: sheet(3, "법학관") }];
    const conference = (id: string, places: ScheduleWindowEntry["places"]): ScheduleWindowEntry => ({ ...entry(id, places), title: "공동 학술대회" });
    const seminar = (id: string, start: string): ScheduleWindowEntry => ({ ...entry(id, law), title: `특강 ${id}`, occurrences: [{ start: { date: "2026-12-01", time: start } }] });

    // Act
    const window = toPlacesWindow(WINDOW, notices, [[conference("i1", business)], [conference("i1", business)], [conference("i1", business), seminar("i2", "09:00")], [seminar("i3", "15:00")]]);

    // Assert
    expect(window.buildings.map(({ building }) => building.name)).toEqual(["법학관", "경영관"]);
    expect(window.buildings[1]?.items).toEqual([
      { notice: notices[0]?.notice, itemId: "i1", title: "공동 학술대회", status: "scheduled", places: [served("경영관", 12)], occurrences: OCCURRENCES, foldedNotices: [{ notice: notices[1]?.notice, itemId: "i1" }, { notice: notices[2]?.notice, itemId: "i1" }] },
    ]);
    expect(window.buildings[0]?.items.map(({ title, foldedNotices }) => [title, foldedNotices.length])).toEqual([["특강 i2", 0], ["특강 i3", 0]]);
  });

  it("leaves out a place with no sheet, an entry with none left, and answers no building for a window with none", () => {
    // Arrange
    const sheetless = [{ place: { text: "국회도서관", name: null, mapTarget: null }, sheet: null }];
    const mixed = [...sheetless, { place: served("경영관", 12), sheet: sheet(12, "경영관") }];

    // Act
    const window = toPlacesWindow(WINDOW, [NOTICE, NOTICE], [[entry("i1", sheetless), entry("i2", [])], [entry("i3", mixed)]]);
    const empty = toPlacesWindow(WINDOW, [NOTICE], [[]]);

    // Assert
    expect(window.buildings.map(({ items }) => items.map((item) => [item.itemId, item.places.map((place) => place.text)]))).toEqual([[["i3", ["경영관"]]]]);
    expect(empty).toEqual({ ...WINDOW, buildings: [] });
  });
});

describe("toPlacesNotice", () => {
  it.each([
    ["a department", "경력개발팀", "경력개발팀"],
    ["an empty department", "", null],
    ["no department", undefined, null],
  ])("names a notice by its source, article and title, with %s", (_case, department, expected) => {
    // Arrange
    const row = { _id: new ObjectId("66a1b2c3d4e5f6a7b8c9d0e1"), sourceId: "skku-notice05", articleNo: 142201, title: "채용설명회 안내", department, schedule: {} };

    // Act & Assert
    expect(toPlacesNotice(row)).toEqual({ sourceId: "skku-notice05", articleNo: 142201, title: "채용설명회 안내", department: expected });
  });
});
