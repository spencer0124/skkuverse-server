import { isMediaUrl } from "./media-url";

describe("isMediaUrl", () => {
  it("accepts only objects on the media host", () => {
    expect(isMediaUrl("https://media.skkuverse.com/a.png")).toBe(true);
    expect(isMediaUrl("https://media.skkuverse.com.evil.com/a.png")).toBe(false);
  });
});
