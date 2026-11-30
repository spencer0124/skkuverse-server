/**
 * The choices of the day map: a notice posted on several boards shows as its earliest copy, the one every copy's `dupOf`
 * names, whichever copies the read returned; a building's items run through the day (an entry that began before the day,
 * or on it with no time, leads; a timed start sits at its minute; a deadline alone at its end, a day's end when it has no
 * time; ties by notice and item id); and buildings come by item count, then name, then skkuId.
 */
import { ObjectId } from "mongodb";
import type { DayBuilding, DayItem } from "./notices-v2-places.types";
import { orderBuildings, orderDayItems, selectEarliestCopies } from "./notices-v2-places.rules";

const idOf = (n: number): ObjectId => new ObjectId(n.toString(16).padStart(24, "0"));
const DATE = "2026-12-01";

const item = (itemId: string, times: Pick<DayItem, "start" | "end">, sourceId = "skku-notice02", articleNo = 1): DayItem => ({
  notice: { sourceId, articleNo, title: "공지", department: null },
  itemId,
  title: itemId,
  status: "scheduled",
  ...times,
  places: [{ text: "경영관", name: "경영관 33", mapTarget: { skkuId: 12, spaceCd: null } }],
});

const building = (skkuId: number, name: string, count: number): DayBuilding => ({
  building: { skkuId, name, code: null, campus: "hssc" },
  items: Array.from({ length: count }, (_unused, index) => item(`i${index}`, { start: { date: DATE } })),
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

describe("orderDayItems", () => {
  it("leads with what fills the day, then each timed start at its minute, then a deadline at its end, a day's end with no time last", () => {
    // Arrange
    const items = [
      item("deadline-day", { end: { date: DATE } }),
      item("deadline-17", { end: { date: DATE, time: "17:00" } }),
      item("start-14", { start: { date: DATE, time: "14:00" }, end: { date: DATE, time: "16:00" } }),
      item("all-day", { start: { date: DATE } }),
      item("from-yesterday", { start: { date: "2026-11-30", time: "22:00" }, end: { date: DATE, time: "02:00" } }),
      item("start-09", { start: { date: DATE, time: "09:00" } }),
      item("deadline-range", { end: { date: "2026-11-28", latest: "2026-12-03" } }),
    ];

    // Act
    const ordered = orderDayItems(items, DATE);

    // Assert
    expect(ordered.map(({ itemId }) => itemId)).toEqual(["all-day", "from-yesterday", "start-09", "start-14", "deadline-17", "deadline-day", "deadline-range"]);
  });

  it("orders items at the same minute by source, article and item id", () => {
    // Arrange
    const items = [item("i2", { start: { date: DATE } }, "skku-notice02", 7), item("i1", { start: { date: DATE } }, "skku-notice02", 7), item("i1", { start: { date: DATE } }, "skku-notice02", 3), item("i1", { start: { date: DATE } }, "cse-undergrad", 9)];

    // Act
    const ordered = orderDayItems(items, DATE);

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
