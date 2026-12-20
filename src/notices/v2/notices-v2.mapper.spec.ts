import { textOrNull } from "./notices-v2.mapper";

describe("textOrNull", () => {
  it.each([
    ["", null],
    [null, null],
    [undefined, null],
    [" ", " "],
    ["학부통합(학사)", "학부통합(학사)"],
  ])("%j → %j", (value, expected) => {
    // Act & Assert
    expect(textOrNull(value)).toBe(expected);
  });
});
