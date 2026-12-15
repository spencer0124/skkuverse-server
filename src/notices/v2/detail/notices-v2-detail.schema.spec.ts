/**
 * The v2 detail route's input: a source the committed sources.json holds and a numeric article number, read as a number.
 * The source is checked first, as on the released detail route. The share route's input is a share code of exactly
 * eight characters from A-Z, a-z, 0-9, `_` and `-`.
 */
import { noticeDetailRequestV2, noticeShareRequestV2 } from "./notices-v2-detail.schema";

describe("noticeDetailRequestV2", () => {
  it("reads a known source and a numeric article number", () => {
    // Act & Assert
    expect(noticeDetailRequestV2.parse({ sourceId: "skku-notice02", articleNo: "140482" })).toEqual({ sourceId: "skku-notice02", articleNo: 140482 });
  });

  it.each([
    [{ sourceId: "nope", articleNo: "1" }, "sourceId", "unknown sourceId: nope"],
    [{ sourceId: "skku-notice02", articleNo: "abc" }, "articleNo", "articleNo must be numeric"],
    [{ sourceId: "skku-notice02", articleNo: "1.5" }, "articleNo", "articleNo must be numeric"],
    [{ sourceId: "skku-notice02", articleNo: "-1" }, "articleNo", "articleNo must be numeric"],
  ])("refuses %j", (input, path, message) => {
    // Act
    const issue = noticeDetailRequestV2.safeParse(input).error?.issues[0];

    // Assert
    expect([issue?.path.join("."), issue?.message]).toEqual([path, message]);
  });
});

describe("noticeShareRequestV2", () => {
  it.each(["Ab3-_xYz", "00000000", "________", "--------", "ZZZZzzzz"])("reads the share code %j as it is", (code) => {
    // Act & Assert
    expect(noticeShareRequestV2.parse({ code })).toEqual({ code });
  });

  it.each([
    ["seven characters", "Ab3-_xY"],
    ["nine characters", "Ab3-_xYzQ"],
    ["none", ""],
    ["a character outside the alphabet", "Ab3.xYzQ"],
    ["a space", "Ab3 xYzQ"],
    ["a non-ASCII letter", "Ab3-_xY\u00e9"],
    ["a line break at the end", "Ab3-_xY\n"],
    ["a percent escape", "Ab3%2DxYz"],
  ])("refuses %s", (_case, code) => {
    // Act
    const issue = noticeShareRequestV2.safeParse({ code }).error?.issues[0];

    // Assert
    expect([issue?.path.join("."), issue?.message]).toEqual(["code", "code must be 8 characters from A-Z, a-z, 0-9, _ and -"]);
  });

  it("refuses a code that is not a string", () => {
    // Act & Assert
    expect(noticeShareRequestV2.safeParse({ code: { $ne: "" } }).success).toBe(false);
  });
});
