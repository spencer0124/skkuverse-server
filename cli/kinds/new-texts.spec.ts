import { newTextProblems } from "./new-texts";

const told = (before: Parameters<typeof newTextProblems>[0], after: Parameters<typeof newTextProblems>[1]): string[] => newTextProblems(before, after).map(({ path, message }) => `${path.join(".")}: ${message}`);

describe("newTextProblems", () => {
  it.each(["2027-02-29", "2027-02-30T00:00:00+09:00", "2027-04-31T09:00:00Z", "2027-13-01"])("refuses %s, a day no calendar has", (text) => {
    expect(told({ items: [] }, { items: [{ until: text }] })).toEqual([`items.0.until: ${text.slice(0, 10)} is no day of the calendar, and would be read as a later one`]);
  });

  it.each(["2028-02-29", "2027-02-28T24:00:00+09:00", "2027-02-30 is a typo", "12-25", "S1-4-420"])("passes %s", (text) => {
    expect(told(null, { text })).toEqual([]);
  });

  it.each(["", " ", "\u200b", "\u3164", "\u00a0\n"])("refuses %j, where riders would see nothing", (text) => {
    expect(told({ ko: "정문" }, { ko: text })).toEqual(["ko: is blank: nobody would see anything here; write it, or leave the field out if it may be"]);
    expect(told("쉬는 날", text)).toEqual([": is blank: nobody would see anything here; write it, or leave the field out if it may be"]);
  });

  it("leaves what was stored before alone, wherever the change moves it, but not one more of the same", () => {
    const old = { name: "", until: "2027-02-30" };

    expect(told({ items: [old] }, { items: [{ name: "새 이름" }, old] })).toEqual([]);
    expect(told({ items: [old] }, { items: [old, { name: "" }] })).toHaveLength(1);
    expect(told({ items: [old] }, null)).toEqual([]);
  });
});
