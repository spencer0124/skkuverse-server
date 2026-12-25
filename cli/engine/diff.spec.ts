import { differencesOf, pathText, thingDifferences } from "./diff";

describe("differencesOf", () => {
  it("names each changed, added and removed field by its path", () => {
    const before = { photo: { original: "a.jpg", localized: { ko: "ko.jpg" } }, name: { ko: "정자역" } };
    const after = { photo: { original: "b.jpg" }, name: { ko: "정자역", en: "Jeongja" } };

    expect(differencesOf(before, after)).toEqual([
      { sign: "~", path: "photo.original", before: "a.jpg", after: "b.jpg" },
      { sign: "-", path: "photo.localized", before: { ko: "ko.jpg" } },
      { sign: "+", path: "name.en", after: "Jeongja" },
    ]);
  });

  it("follows the items of a list by id, so one taken out of the middle is one difference", () => {
    const before = { items: [{ id: "a", n: 1 }, { id: "b", n: 2 }, { id: "c", n: 3 }] };
    const after = { items: [{ id: "a", n: 1 }, { id: "c", n: 4 }, { id: "d", n: 5 }] };

    expect(differencesOf(before, after)).toEqual([
      { sign: "-", path: "items[b]", before: { id: "b", n: 2 } },
      { sign: "~", path: "items[c].n", before: 3, after: 4 },
      { sign: "+", path: "items[d]", after: { id: "d", n: 5 }, place: "last, after c" },
    ]);
  });

  it("tells a new order of the same items", () => {
    expect(differencesOf([{ id: "a" }, { id: "b" }], [{ id: "b" }, { id: "a" }], "items")).toEqual([{ sign: "~", path: "items (order)", before: ["a", "b"], after: ["b", "a"] }]);
  });

  it("says where a new item stands, and shows a swap as a move, whatever field names the items", () => {
    const [bus, subway] = [{ kind: "bus", groupId: "hssc" }, { kind: "subway", stationId: "hyehwa" }];

    expect(differencesOf([bus], [subway, bus], "items")).toEqual([{ sign: "+", path: "items[hyehwa]", after: subway, place: "first" }]);
    expect(differencesOf([bus, subway], [subway, bus], "items")).toEqual([{ sign: "~", path: "items (order)", before: ["hssc", "hyehwa"], after: ["hyehwa", "hssc"] }]);
    expect(differencesOf(["a", "b"], ["b", "a"])).toEqual([{ sign: "~", path: "(order)", before: ["a", "b"], after: ["b", "a"] }]);
  });

  it("shows only the points put into a list without ids, and element by element when its length stays", () => {
    expect(differencesOf([1, 2, 3], [1, 9, 2, 3], "path")).toEqual([{ sign: "+", path: "path[1]", after: 9 }]);
    expect(differencesOf([1, 2, 3], [1, 9, 3], "path")).toEqual([{ sign: "~", path: "path[1]", before: 2, after: 9 }]);
  });

  it("ignores the order of an object's keys", () => {
    expect(differencesOf({ a: 1, b: 2 }, { b: 2, a: 1 })).toEqual([]);
  });

  it("tells a key that every object has by birth as added or removed, not as changed", () => {
    expect(differencesOf({ regular: 1 }, { regular: 1, constructor: 2 })).toEqual([{ sign: "+", path: "constructor", after: 2 }]);
    expect(differencesOf({ toString: 2 }, {})).toEqual([{ sign: "-", path: "toString", before: 2 }]);
  });
});

describe("thingDifferences", () => {
  it("tells a thing that comes or goes field by field, and a bare text whole", () => {
    expect(thingDifferences(null, { id: "x", on: true })).toEqual([
      { sign: "+", path: "id", after: "x" },
      { sign: "+", path: "on", after: true },
    ]);
    expect(thingDifferences({ id: "x" }, null)).toEqual([{ sign: "-", path: "id", before: "x" }]);
    expect(thingDifferences(null, "건학기념일")).toEqual([{ sign: "+", path: "", after: "건학기념일" }]);
    expect(thingDifferences("a", null)).toEqual([{ sign: "-", path: "", before: "a" }]);
  });
});

describe("pathText", () => {
  it("writes list places in brackets", () => {
    expect(pathText(["stations", 2, "name"])).toBe("stations[2].name");
    expect(pathText([])).toBe("");
  });
});
