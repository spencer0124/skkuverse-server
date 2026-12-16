/**
 * The list's reshaping: the page cut from a read of limit + 1, and the cursor encoding
 * (ADR 0007: `c` is still emitted, so a rollback can decode it).
 *
 * The rows read by id come back in the served rows' order, whatever order the read returned them in.
 */
import { ObjectId } from "mongodb";
import { readCursor } from "../../../__tests__/helpers/notices/cursor";
import { encodeCursor, toListOrder, toNextPage } from "./notices-list.mapper";

const OID = "66a1b2c3d4e5f6a7b8c9d0e1";
const ISO = "2026-04-01T00:00:00.000Z";

describe("encodeCursor", () => {
  it("still emits c, so a cursor minted here survives a rollback", () => {
    // Arrange
    const encoded = encodeCursor({ d: "2026-04-01", c: ISO, i: OID });

    // Act
    const decoded = JSON.parse(Buffer.from(encoded, "base64url").toString());

    // Assert
    expect(decoded).toEqual({ d: "2026-04-01", c: ISO, i: OID });
  });

  it("round-trips through the cursor payload", () => {
    // Act
    const payload = { d: "2026-04-01", c: ISO, i: OID };

    // Assert
    expect(readCursor(encodeCursor(payload))).toEqual(payload);
  });
});

describe("toNextPage", () => {
  const row = { _id: new ObjectId(OID), date: "2026-10-12", crawledAt: new Date(ISO) };

  it("seeds the cursor from the row the next page starts after", () => {
    // Act
    const next = toNextPage(row);

    // Assert
    expect(next.hasMore).toBe(true);
    expect(readCursor(next.nextCursor)).toEqual({ d: "2026-10-12", c: ISO, i: OID });
  });

  it("has no cursor and no next page without such a row", () => {
    // Act & Assert
    expect(toNextPage(undefined)).toEqual({ nextCursor: null, hasMore: false });
  });
});

describe("toListOrder", () => {
  const row = (n: number) => ({ _id: new ObjectId(n.toString(16).padStart(24, "0")), sourceId: "skku-main", articleNo: n, title: `t${n}`, date: "2026-10-01", crawledAt: new Date(ISO), sourceUrl: "u" });

  it("puts the rows read in the order of the served rows", () => {
    // Arrange
    const servedRows = [row(3), row(1), row(2)].map(({ _id }) => ({ _id }));

    // Act
    const ordered = toListOrder([row(1), row(2), row(3)], servedRows);

    // Assert
    expect(ordered.map((listRow) => listRow.articleNo)).toEqual([3, 1, 2]);
  });

  it("leaves out a served row the read did not return", () => {
    // Arrange
    const servedRows = [row(3), row(2), row(1)].map(({ _id }) => ({ _id }));

    // Act
    const ordered = toListOrder([row(1), row(3)], servedRows);

    // Assert
    expect(ordered.map((listRow) => listRow.articleNo)).toEqual([3, 1]);
  });
});
