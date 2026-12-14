/**
 * The list's one decision: on a read of several boards, each article is one row (umbrella ADR 0001): selectShownRows
 * keeps a scanned row only when it is its cluster's shown copy, the first in list order.
 */
import { ObjectId } from "mongodb";
import { selectShownRows } from "./notices-list.rules";

describe("selectShownRows", () => {
  const id = (n: number) => new ObjectId(n.toString(16).padStart(24, "0"));
  const crawled = (hour: number) => new Date(`2026-10-20T${String(hour).padStart(2, "0")}:00:00Z`);
  // A batch is in list order: date desc, then _id desc.
  const copy = (n: number, dupOf?: number, hour = 1) => ({ _id: id(n), crawledAt: crawled(hour), ...(dupOf === undefined ? {} : { dupOf: id(dupOf) }) });
  const ids = (rows: Array<{ _id: ObjectId }>) => rows.map((row) => row._id.toHexString());
  const keys = (...ns: number[]) => new Set(ns.map((n) => id(n).toHexString()));

  it("keeps the first copy in list order and drops the later copies of its cluster", () => {
    // Arrange
    const batch = [copy(3, 1), copy(2, 1), copy(1, 1)];

    // Act & Assert
    expect(ids(selectShownRows(batch, keys()))).toEqual([id(3).toHexString()]);
  });

  it("keeps the first copy though a later copy was crawled after it", () => {
    // Arrange
    const batch = [copy(3, 1, 1), copy(2, 1, 9)];

    // Act & Assert
    expect(ids(selectShownRows(batch, keys()))).toEqual([id(3).toHexString()]);
  });

  it("drops every row of a cluster that a decided key holds, as an earlier page or scan served it", () => {
    // Arrange
    const batch = [copy(3, 1), copy(2, 1)];

    // Act & Assert
    expect(selectShownRows(batch, keys(1))).toEqual([]);
  });

  it("keeps a row whose cluster no decided key holds", () => {
    // Arrange
    const batch = [copy(2, 1)];

    // Act & Assert
    expect(ids(selectShownRows(batch, keys(9)))).toEqual([id(2).toHexString()]);
  });

  it("keeps the first row of each cluster in batch order across interleaved clusters", () => {
    // Arrange
    const batch = [copy(6, 101), copy(5, 104), copy(4, 101), copy(3, 107), copy(2, 104), copy(1)];

    // Act & Assert
    expect(ids(selectShownRows(batch, keys(107)))).toEqual([id(6), id(5), id(1)].map((oid) => oid.toHexString()));
  });

  it("keys a notice the crawler has not linked yet on its own _id", () => {
    // Arrange
    const batch = [copy(2), copy(1)];

    // Act & Assert
    expect(ids(selectShownRows(batch, keys(1)))).toEqual([id(2).toHexString()]);
  });

  it("collapses copies on one board too, since it compares copies and never their boards", () => {
    // Arrange
    const batch = [
      { ...copy(2, 1), sourceId: "skku-notice03" },
      { ...copy(1, 1), sourceId: "skku-notice03" },
    ];

    // Act & Assert
    expect(ids(selectShownRows(batch, keys()))).toEqual([id(2).toHexString()]);
  });
});
