import { visible } from "./visible";

describe("visible", () => {
  it.each([
    ["a zero-width space", "Exit 3\u200b", "Exit 3\\u200b"],
    ["an order to write from right to left", "\u202e정자역", "\\u202e정자역"],
    ["a line break", "typo\nnext  undo 4", "typo\\u000anext  undo 4"],
    ["the codes that colour a terminal", "a\u009b31mred\u001b[0m\u007f", "a\\u009b31mred\\u001b[0m\\u007f"],
    ["a space that is none", "a\u00a0b\u3000c\u3164", "a\\u00a0b\\u3000c\\u3164"],
    ["a character beyond the first 65,536", "a\u{e0041}", "a\\udb40\\udc41"],
    ["a syllable put together from its letters", "\u110c\u1161 자", "\\u110c\\u1161 자"],
  ])("writes %s so that it is seen", (_label, text, shown) => {
    expect(visible(text)).toBe(shown);
  });

  it("leaves what is seen as it is, and JSON readable", () => {
    const value = { ko: "정문 10.20.30.40 «é» 🎉", en: "Exit 3\u200b\u202e" };

    expect(visible(value.ko)).toBe(value.ko);
    expect(JSON.parse(visible(JSON.stringify(value)))).toEqual(value);
  });
});
