/**
 * The choices of the places map: a notice posted on several boards shows as its earliest copy, the one every copy's
 * `dupOf` names, whichever copies the read returned; the window asked for none is today and the six days after it; a
 * building's items come by their first occurrence's start (a day with no time at its first minute), a deadline alone by
 * its end (a day with no time at its last minute), ties by notice and item id; and buildings come by item count, then
 * name, then skkuId.
 */
import { ObjectId } from "mongodb";
import type { PlacesBuilding, PlacesItem } from "./notices-v2-places.types";
import { orderBuildings, orderItems, selectEarliestCopies, toDefaultWindow } from "./notices-v2-places.rules";

const idOf = (n: number): ObjectId => new ObjectId(n.toString(16).padStart(24, "0"));

const item = (itemId: string, occurrences: PlacesItem["occurrences"], sourceId = "skku-notice02", articleNo = 1): PlacesItem => ({
  notice: { sourceId, articleNo, title: "공지", department: null },
  itemId,
  title: itemId,
  status: "scheduled",
  places: [{ text: "경영관", name: "경영관 33", mapTarget: { skkuId: 12, spaceCd: null } }],
  occurrences,
});

const building = (skkuId: number, name: string, count: number): PlacesBuilding => ({
  building: { skkuId, name, code: null, campus: "hssc" },
  items: Array.from({ length: count }, (_unused, index) => item(`i${index}`, [{ start: { date: "2026-12-01" } }])),
});

describe("selectEarliestCopies", () => {
  it("keeps one copy per article, the one with the smallest id, and each notice with no copies", () => {
    // Arrange
    const rows = [
      { _id: idOf(9), dupOf: idOf(3) },
      { _id: idOf(3), dupOf: idOf(3) },
      { _id: idOf(5), dupOf: idOf(3) },
      { _id: idOf(7), dupOf: null },
      { _id: idOf(8) },
    ];

    // Act
    const kept = selectEarliestCopies(rows);

    // Assert
    expect(kept.map((row) => row._id.toHexString()).sort()).toEqual([idOf(3), idOf(7), idOf(8)].map((id) => id.toHexString()));
  });

  it("keeps the earliest copy the read returned when the one dupOf names is missing", () => {
    // Arrange
    const rows = [{ _id: idOf(9), dupOf: idOf(3) }, { _id: idOf(5), dupOf: idOf(3) }];

    // Act & Assert
    expect(selectEarliestCopies(rows)).toEqual([{ _id: idOf(5), dupOf: idOf(3) }]);
  });
});

describe("toDefaultWindow", () => {
  it.each([
    ["2026-12-01", { from: "2026-12-01", to: "2026-12-07" }],
    ["2026-12-28", { from: "2026-12-28", to: "2027-01-03" }],
    ["2028-02-26", { from: "2028-02-26", to: "2028-03-03" }],
  ])("is %s and the six days after it", (today, window) => {
    // Act & Assert
    expect(toDefaultWindow(today)).toEqual(window);
  });
});

describe("orderItems", () => {
  it("orders by the first occurrence's start, a deadline alone by its end, days with no time at their first or last minute", () => {
    // Arrange
    const items = [
      item("deadline-day", [{ end: { date: "2026-12-01" } }]),
      item("deadline-17", [{ end: { date: "2026-12-01", time: "17:00" } }]),
      item("start-14", [{ start: { date: "2026-12-01", time: "14:00" }, end: { date: "2026-12-01", time: "16:00" } }]),
      item("all-day", [{ start: { date: "2026-12-01" } }]),
      item("from-november", [{ start: { date: "2026-11-28" }, end: { date: "2026-12-04" } }]),
      item("next-day-09", [{ start: { date: "2026-12-02", time: "09:00" } }]),
      item("weekly", [{ start: { date: "2026-12-01", time: "09:00" } }, { start: { date: "2026-12-08", time: "09:00" } }]),
      item("deadline-range", [{ end: { date: "2026-11-30", latest: "2026-12-03" } }]),
    ];

    // Act
    const ordered = orderItems(items);

    // Assert
    expect(ordered.map(({ itemId }) => itemId)).toEqual(["from-november", "deadline-range", "all-day", "weekly", "start-14", "deadline-17", "deadline-day", "next-day-09"]);
  });

  it("orders items that start at the same minute by source, article and item id", () => {
    // Arrange
    const at = [{ start: { date: "2026-12-01" } }];
    const items = [item("i2", at, "skku-notice02", 7), item("i1", at, "skku-notice02", 7), item("i1", at, "skku-notice02", 3), item("i1", at, "cse-undergrad", 9)];

    // Act
    const ordered = orderItems(items);

    // Assert
    expect(ordered.map(({ notice, itemId }) => `${notice.sourceId}/${notice.articleNo}/${itemId}`)).toEqual(["cse-undergrad/9/i1", "skku-notice02/3/i1", "skku-notice02/7/i1", "skku-notice02/7/i2"]);
  });
});

describe("orderBuildings", () => {
  it("orders by item count, most first, then by name, then by skkuId", () => {
    // Arrange
    const buildings = [building(3, "법학관", 1), building(64, "금잔디광장", 1), building(27, "삼성학술정보관", 2), building(12, "경영관", 3), building(2, "법학관", 1)];

    // Act
    const ordered = orderBuildings(buildings);

    // Assert
    expect(ordered.map(({ building: { skkuId } }) => skkuId)).toEqual([12, 27, 64, 2, 3]);
  });
});
