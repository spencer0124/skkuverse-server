/**
 * toListTitle: the stored `listTitle` serves its `text` when it is of the current version and the text is a non-empty
 * string; every other stored value, which is any that the server cannot read as that, serves null and never throws.
 */
import { toListTitle } from "./notices-v2-list.rules";

const stored = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({ text: "장학생 선발 안내", version: "listTitle-1", ...extra });

describe("toListTitle", () => {
  it("serves the text of a stored list title of the current version", () => {
    // Act & Assert
    expect(toListTitle(stored())).toBe("장학생 선발 안내");
  });

  it("reads only the text and the version, so the fields the list read leaves out change nothing", () => {
    // Act & Assert
    expect(toListTitle(stored({ reason: null, segments: [{ text: "x" }], run: { model: "m" } }))).toBe("장학생 선발 안내");
  });

  it.each([
    ["none stored", undefined],
    ["a null list title", null],
    ["a null text", stored({ text: null })],
    ["an empty text", stored({ text: "" })],
    ["no text", { version: "listTitle-1" }],
    ["a text that is no string", stored({ text: 3 })],
    ["another version", stored({ version: "listTitle-2" })],
    ["no version", { text: "장학생 선발 안내" }],
    ["a version that is no string", stored({ version: 1 })],
    ["a list title that is a string", "장학생 선발 안내"],
    ["a list title that is an array", ["장학생 선발 안내"]],
  ])("serves null for %s", (_case, value) => {
    // Act & Assert
    expect(toListTitle(value)).toBeNull();
  });
});
