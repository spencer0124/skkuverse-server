import { isKeyExpired } from "./bus-cache.rules";

describe("isKeyExpired", () => {
  const NOW = new Date("2026-10-20T01:00:00Z");

  it.each([
    ["59.999 s", 59_999, false],
    ["60 s", 60_000, false],
    ["60.001 s", 60_001, true],
    ["a write at the read's own instant", 0, false],
    ["a write after the read's instant", -1_000, false],
  ])("a key written %s before the read is expired: %s", (_age, ageMs, expired) => {
    expect(isKeyExpired(new Date(NOW.getTime() - ageMs), NOW)).toBe(expired);
  });
});
