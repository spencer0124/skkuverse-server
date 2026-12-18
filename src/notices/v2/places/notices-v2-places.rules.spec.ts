/**
 * The choices of the places map: a notice posted on several boards shows as its earliest copy, the one with the
 * smallest id, whichever copies the read returned, and the copies come back in posting order; entries of different
 * notices that announce one event fold into the first of them (ADR 0024), compared with that first entry only, never
 * with the entries folded into it, and a group holds one entry of each notice; the window asked for none is today and the six days after it; a building's items
 * come by their first occurrence's start (a day with no time at its first minute), a deadline alone by its end (a day
 * with no time at its last minute), ties by notice and item id; and buildings come by item count, then name, then skkuId.
 */
import { ObjectId } from "mongodb";
import type { PlacesBuilding, PlacesItem } from "./notices-v2-places.types";
import { foldSameEvents, orderBuildings, orderItems, selectEarliestCopies, toDefaultWindow } from "./notices-v2-places.rules";

const idOf = (n: number): ObjectId => new ObjectId(n.toString(16).padStart(24, "0"));

const item = (itemId: string, occurrences: PlacesItem["occurrences"], sourceId = "skku-notice02", articleNo = 1): PlacesItem => ({
  notice: { sourceId, articleNo, title: "공지", department: null },
  itemId,
  title: itemId,
  status: "scheduled",
  places: [{ text: "경영관", name: "경영관 33", mapTarget: { skkuId: 12, spaceCd: null } }],
  occurrences,
  foldedNotices: [],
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

  it("returns the kept copies in posting order, by id, whatever order the read returned them in", () => {
    // Arrange
    const rows = [
      { _id: idOf(8) },
      { _id: idOf(9), dupOf: idOf(3) },
      { _id: idOf(7), dupOf: null },
      { _id: idOf(3), dupOf: idOf(3) },
      { _id: idOf(5), dupOf: idOf(3) },
    ];

    // Act
    const kept = selectEarliestCopies(rows);

    // Assert
    expect(kept.map((row) => row._id.toHexString())).toEqual([idOf(3), idOf(7), idOf(8)].map((id) => id.toHexString()));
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

describe("foldSameEvents", () => {
  const DAY = "2026-12-16";
  const AFTERNOON = [{ start: { date: DAY, time: "13:00" }, end: { date: DAY, time: "18:30" } }];
  const entry = (sourceId: string, title: string, extra: Partial<PlacesItem> = {}, articleNo = 1): PlacesItem => ({ ...item("i1", AFTERNOON, sourceId, articleNo), title, ...extra });
  const groups = (items: PlacesItem[]) => foldSameEvents(items).map(({ notice, foldedNotices }) => [notice.sourceId, foldedNotices.map((folded) => folded.notice.sourceId)]);

  it("folds the notices that announce one event into the first, and leaves another event in the same hour alone", () => {
    // Arrange
    const soc = entry("soc", "사회학과-아동청소년학과 공동학술대회", {}, 228477);
    const coe = entry("coe-undergrad", "2026 아동청소년학과·사회학과 공동 학술대회");
    const child = entry("child-grad", "2026 아동청소년학과·사회학과 공동 학술대회");
    const ssai = entry("sscience-grad", "SSAI ON 라운드테이블 (AI 시대의 인간 발달과 사회 변동)");
    const liberal = entry("liberalarts-undergrad", "2026 아동청소년학과·사회학과 공동 학술대회");

    // Act
    const folded = foldSameEvents([soc, coe, child, ssai, liberal]);

    // Assert
    expect(folded).toEqual([{ ...soc, foldedNotices: [coe, child, liberal].map(({ notice, itemId }) => ({ notice, itemId })) }, ssai]);
    expect(folded.map(({ notice }) => notice.sourceId)).toEqual(["soc", "sscience-grad"]);
  });

  it("answers no item for none, and an item with no folded notices for one", () => {
    // Act & Assert
    expect(foldSameEvents([])).toEqual([]);
    expect(groups([entry("soc", "학술대회")])).toEqual([["soc", []]]);
  });

  it.each([
    ["a start time half an hour later", { occurrences: [{ start: { date: DAY, time: "13:30" }, end: { date: DAY, time: "18:30" } }] }],
    ["a start time where the first has none", { occurrences: [{ start: { date: DAY } }] }],
    ["another first day", { occurrences: [{ start: { date: "2026-12-17", time: "13:00" }, end: { date: "2026-12-17", time: "18:30" } }] }],
    ["another status", { status: "cancelled" as const }],
    ["a deadline on the same day, which has no start time", { occurrences: [{ end: { date: DAY, time: "13:00" } }] }],
  ])("keeps an entry of another notice apart when it has %s", (_case, extra) => {
    // Arrange
    const items = [entry("soc", "학술대회"), entry("coe", "학술대회", extra)];

    // Act & Assert
    expect(groups(items)).toEqual([["soc", []], ["coe", []]]);
  });

  it("keeps the entries of one notice apart, however alike they are", () => {
    // Arrange
    const items = [entry("soc", "학술대회"), entry("soc", "학술대회", { itemId: "i2" })];

    // Act & Assert
    expect(groups(items)).toEqual([["soc", []], ["soc", []]]);
  });

  it.each([
    ["two entries with no start time, whatever their end", [{ start: { date: DAY } }], [{ start: { date: DAY }, end: { date: "2026-12-18" } }]],
    ["two deadlines on one day, which start nowhere", [{ end: { date: DAY, time: "17:00" } }], [{ end: { date: DAY, time: "23:00" } }]],
  ])("folds %s", (_case, first, second) => {
    // Arrange
    const items = [entry("soc", "학술대회", { occurrences: first }), entry("coe", "학술대회", { occurrences: second })];

    // Act & Assert
    expect(groups(items)).toEqual([["soc", ["coe"]]]);
  });

  it("folds an entry of another article on the same board", () => {
    // Arrange
    const items = [entry("skku-notice02", "학술대회", {}, 10), entry("skku-notice02", "학술대회", {}, 11)];

    // Act
    const folded = foldSameEvents(items);

    // Assert
    expect(folded.map(({ notice, foldedNotices }) => [notice.articleNo, foldedNotices.map((other) => other.notice.articleNo)])).toEqual([[10, [11]]]);
  });

  it("keeps the cancelled and the scheduled entry of one event apart, each folding its own repeats", () => {
    // Arrange
    const items = [entry("soc", "학술대회"), entry("coe", "학술대회", { status: "cancelled" }), entry("child", "학술대회"), entry("sci", "학술대회", { status: "cancelled" })];

    // Act & Assert
    expect(groups(items)).toEqual([["soc", ["child"]], ["coe", ["sci"]]]);
  });

  it.each([
    ["one pair of six shared, below 0.2", "가나다라", "다라마바사", [["soc", []], ["coe", []]]],
    ["one pair of five shared, which is 0.2", "가나다라", "다라마바", [["soc", ["coe"]]]],
    ["two pairs of four shared, which is 0.5", "가나다라", "나다라마", [["soc", ["coe"]]]],
    ["no pair shared", "가나다라", "마바사아", [["soc", []], ["coe", []]]],
    ["a one-character title the other repeats", "가", "가", [["soc", ["coe"]]]],
    ["an empty title, which is like nothing", "", "", [["soc", []], ["coe", []]]],
  ])("compares item titles by their shared character pairs: %s", (_case, first, second, expected) => {
    // Arrange
    const items = [entry("soc", first), entry("coe", second)];

    // Act & Assert
    expect(groups(items)).toEqual(expected);
  });

  it.each(["[사회학과 공동 주최]", "【사회학과 공동 주최】", "<사회학과 공동 주최>", "2026.12.16", "2026-12-16", "12/16", "12월 16일", "2026년", "12월", "13:00", "1시 30분", "13시"])(
    "does not count %s in two titles as a sign of one event",
    (noise) => {
      // Arrange
      const items = [entry("soc", `${noise} 회의`), entry("coe", `${noise} 총회`)];

      // Act & Assert
      expect(groups(items)).toEqual([["soc", []], ["coe", []]]);
    },
  );

  it.each([
    ["spacing", "AI  세미나", "ai세미나"],
    ["case", "AI", "ai"],
    ["a bracket, a date, a weekday, a time and a range", "AI 세미나", "[사회학과 공동 주최] ai 세미나 2026.12.16(수) 13:00~18:30"],
    ["a weekday", "가(수)나", "가나"],
  ])("ignores %s when it compares titles", (_case, first, second) => {
    // Arrange
    const items = [entry("soc", first), entry("coe", second)];

    // Act & Assert
    expect(groups(items)).toEqual([["soc", ["coe"]]]);
  });

  it("compares an entry with the first entry of a group only, so a chain of near matches does not join its ends", () => {
    // Arrange
    const items = [entry("first", "가나다라"), entry("second", "다라마바"), entry("third", "마바사아")];

    // Act & Assert
    expect(groups(items)).toEqual([["first", ["second"]], ["third", []]]);
  });

  it("folds only the first entry of a later notice, and keeps its other entries as entries of their own", () => {
    // Arrange
    const lead = entry("soc", "학술대회");
    const firstOfLater = entry("coe", "학술대회");
    const secondOfLater = entry("coe", "학술대회", { itemId: "i2" });

    // Act
    const folded = foldSameEvents([lead, firstOfLater, secondOfLater]);

    // Assert
    expect(folded).toEqual([{ ...lead, foldedNotices: [{ notice: firstOfLater.notice, itemId: "i1" }] }, { ...secondOfLater, foldedNotices: [] }]);
  });

  it("joins an entry to the first group that holds no entry of its notice, though an earlier group's lead matches it", () => {
    // Arrange
    const items = [entry("a", "가나다라"), entry("c", "마바사아"), entry("b", "가나다라"), entry("b", "가나다라마바사아", { itemId: "i2" })];

    // Act & Assert
    expect(groups(items)).toEqual([["a", ["b"]], ["c", ["b"]]]);
  });

  it("joins an entry that matches several groups to the first one", () => {
    // Arrange
    const items = [entry("a", "가나다라"), entry("b", "마바사아"), entry("c", "가나다라마바사아")];

    // Act & Assert
    expect(groups(items)).toEqual([["a", ["c"]], ["b", []]]);
  });
});
