import { toKstOffsetText } from "./kst-offset.util";

describe("toKstOffsetText", () => {
  it.each([
    ["2026-10-19T16:30:00.000Z", "2026-10-20T01:30:00+09:00"],
    ["2026-10-19T16:30:00.400Z", "2026-10-20T01:30:00.400+09:00"],
    ["1988-06-30T15:00:00.000Z", "1988-07-01T00:00:00+09:00"],
    ["1955-01-01T00:00:00.000Z", "1955-01-01T09:00:00+09:00"],
  ])("writes %s as %s, which reads back as the same instant", (instant, text) => {
    const written = toKstOffsetText(new Date(instant));

    expect(written).toBe(text);
    expect(new Date(written).toISOString()).toBe(instant);
  });

  it("throws on an Invalid Date", () => {
    expect(() => toKstOffsetText(new Date(Number.NaN))).toThrow(RangeError);
  });
});
