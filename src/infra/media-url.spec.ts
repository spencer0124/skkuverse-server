import { isMediaUrl } from "./media-url";

describe("isMediaUrl", () => {
  it("accepts only objects on the media host", () => {
    expect(isMediaUrl("https://media.skkuverse.com/a.png")).toBe(true);
    expect(isMediaUrl("https://media.skkuverse.com.evil.com/a.png")).toBe(false);
  });
});

describe("isMediaUrl refuses what is not one clean object URL on the media host", () => {
  it.each([
    ["a non-string", 42],
    ["empty", ""],
    ["a trailing newline", "https://media.skkuverse.com/a.png\n"],
    ["a leading space", " https://media.skkuverse.com/a.png"],
    ["an inner space", "https://media.skkuverse.com/a b.png"],
    ["a user before the host", "https://u@media.skkuverse.com/a.png"],
    ["a user and password", "https://u:p@media.skkuverse.com/a.png"],
    ["another host", "https://evil.com/a.png"],
    ["the root", "https://media.skkuverse.com/"],
    ["a fragment", "https://media.skkuverse.com/a.png#x"],
  ])("refuses %s", (_label, value) => {
    expect(isMediaUrl(value)).toBe(false);
  });

  it("accepts a query on an object", () => {
    expect(isMediaUrl("https://media.skkuverse.com/a.png?v=2")).toBe(true);
  });
});
