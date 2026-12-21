import { AppError } from "../../../http/app.error";
import { NoticesCursorError } from "../../notices.error";
import { decodeCursor, toListTitle, toSearchQuery, toSourceIds } from "./notices-v2-list.rules";

const OID = "66a1b2c3d4e5f6a7b8c9d0e1";
const ISO = "2026-04-01T00:00:00.000Z";
const mint = (payload: Record<string, string>): string => Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");

const stored = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({ text: "장학생 선발 안내", version: "listTitle-1", ...extra });

describe("toListTitle", () => {
  it("serves the text of a stored list title of the current version", () => {
    expect(toListTitle(stored())).toBe("장학생 선발 안내");
  });

  it("reads only the text and the version, so the fields the list read leaves out change nothing", () => {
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
    expect(toListTitle(value)).toBeNull();
  });
});

describe("ADR 0007 D3: decodeCursor — cross-release compatibility", () => {
  it("accepts a {d, c, i} cursor an earlier release minted, and drops c", () => {
    const earlier = mint({ d: "2026-04-01", c: ISO, i: OID });

    expect(decodeCursor(earlier)).toEqual({ d: "2026-04-01", i: OID });
  });

  it("accepts a {d, i} cursor", () => {
    const slim = mint({ d: "2026-04-01", i: OID });

    expect(decodeCursor(slim)).toEqual({ d: "2026-04-01", i: OID });
  });

  it("reads no c, so a c that is no date changes nothing", () => {
    const garbled = mint({ d: "2026-04-01", c: "not-a-date", i: OID });

    expect(decodeCursor(garbled)).toEqual({ d: "2026-04-01", i: OID });
  });
});

describe("ADR 0007 D1: decodeCursor — every stored date shape", () => {
  it.each(["2026-08-05", "2026-07-21 11:15", "2026-03-09 00:00"])("round-trips a cursor minted on %s", (day) => {
    const minted = mint({ d: day, i: OID });

    const decoded = decodeCursor(minted);

    expect(decoded).toEqual({ d: day, i: OID });
  });

  it.each(["", "2026-07", "2026-07 11:15", "2026-07-21T11:15", "2026-07-21 11:15:00", "2026-07-21 1:15", "2026-7-21", "2026-07-21 "])(
    "rejects %j, a shape the crawler never stores",
    (day) => {
      const cursor = Buffer.from(JSON.stringify({ d: day, i: OID }), "utf8").toString("base64url");

      expect(() => decodeCursor(cursor)).toThrow(NoticesCursorError);
    },
  );
});

describe("toSearchQuery", () => {
  it.each([
    ["  hello  ", "hello"],
    ["가".repeat(100), "가".repeat(100)],
    ["😀".repeat(100), "😀".repeat(100)],
    ["", null],
    ["   ", null],
    ["x".repeat(101), null],
    ["😀".repeat(101), null],
    ["abc\u0000def", null],
    ["abc\u007fdef", null],
    [["a"], null],
    [undefined, null],
  ])("%j → %j", (raw, expected) => {
    expect(toSearchQuery(raw)).toBe(expected);
  });
});

describe("toSourceIds", () => {
  const known = (id: string): boolean => id.startsWith("ok-");

  it("splits, trims and drops empty ids", () => {
    expect(toSourceIds(" ok-a, ,ok-b ,", known)).toEqual(["ok-a", "ok-b"]);
  });

  it("takes one id and twenty ids", () => {
    const twenty = Array.from({ length: 20 }, (_, i) => `ok-${i}`).join(",");

    expect([toSourceIds("ok-a", known), toSourceIds(twenty, known)].map((ids) => ids.length)).toEqual([1, 20]);
  });

  it.each(["", " , ", Array.from({ length: 21 }, (_, i) => `ok-${i}`).join(",")])("refuses no ids or more than twenty (%#)", (raw) => {
    expect(() => toSourceIds(raw, known)).toThrow(
      new AppError("INVALID_PARAMS", "sourceIds: 1-20 comma-separated source IDs required", 400),
    );
  });

  it("checks the count before the ids, and names the first unknown id", () => {
    expect(() => toSourceIds("ok-a,nope,also-nope", known)).toThrow(
      new AppError("INVALID_SOURCE_ID", "unknown sourceId: nope", 400),
    );
  });
});
