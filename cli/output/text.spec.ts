import { kst } from "./text";

describe("kst", () => {
  it.each([
    ["2026-10-19T16:30:00.000Z", "2026-10-20 01:30 KST"],
    ["2026-10-19T14:59:59.999Z", "2026-10-19 23:59 KST"],
    ["1988-06-30T15:00:00.000Z", "1988-07-01 00:00 KST"],
  ])("prints %s as %s", (at, text) => {
    expect(kst(at)).toBe(text);
  });

  it("throws on a time it cannot read", () => {
    expect(() => kst("Invalid date")).toThrow(RangeError);
  });
});
