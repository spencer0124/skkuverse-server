/**
 * What the day map reads and takes. A notice as the read projects it parses with its schedule passed through unread, and
 * one missing its id, source, article number or title is refused, while a department, a `dupOf` or a schedule may be
 * absent. The route takes a window, `from` and `to` (calendar days `YYYY-MM-DD`), both or neither, `to` no earlier than
 * `from` and at most six days after it.
 */
import { ObjectId } from "mongodb";
import { noticePlacesRequest, placedNoticeRow } from "./notices-v2-places.schema";

// The projected fields of a notice the crawler stored on 2026-11-16 (skku-main 140957), its schedule trimmed to one item.
const CAPTURED = {
  _id: new ObjectId("6ae1ab829a7ad5ba3265285c"),
  sourceId: "skku-main",
  articleNo: 140957,
  title: "2026학년도 국제동계학기(WISE) 조교(TA/OA/HA) 모집 안내 (신청종료)",
  department: "학부통합(학사)",
  dupOf: new ObjectId("6ae1ab829a7ad5ba3265285c"),
  schedule: { version: "schedule-2", items: [{ id: "571719b5", title: "조교 오리엔테이션", status: "scheduled", start: { date: "2026-12-17", time: "15:00" }, place: { text: "국제관", id: "building:hssc:109", campus: "hssc" } }] },
};

describe("placedNoticeRow", () => {
  it("parses a captured notice, its schedule passed through as stored", () => {
    // Act & Assert
    expect(placedNoticeRow.parse(CAPTURED)).toEqual(CAPTURED);
  });

  it.each(["_id", "sourceId", "articleNo", "title"])("refuses a notice without %s", (field) => {
    // Arrange
    const missing: Record<string, unknown> = { ...CAPTURED };
    delete missing[field];

    // Act & Assert
    expect(placedNoticeRow.safeParse(missing).success).toBe(false);
  });

  it.each(["department", "dupOf", "schedule"])("takes a notice without %s", (field) => {
    // Arrange
    const missing: Record<string, unknown> = { ...CAPTURED };
    delete missing[field];

    // Act & Assert
    expect(placedNoticeRow.safeParse(missing).success).toBe(true);
  });
});

describe("noticePlacesRequest", () => {
  it.each([
    [{ from: "2026-12-01", to: "2026-12-07" }],
    [{ from: "2026-12-01", to: "2026-12-01" }],
    [{ from: "2028-02-26", to: "2028-03-03" }],
    [{}],
  ])("takes %j", (query) => {
    // Act & Assert
    expect(noticePlacesRequest.parse(query)).toEqual(query);
  });

  it.each(["2026-13-01", "2027-02-29", "2026-12-1", "20261201", "tomorrow", ""])("refuses from=%j at its field", (from) => {
    // Act
    const issue = noticePlacesRequest.safeParse({ from, to: "2026-12-07" }).error?.issues[0];

    // Assert
    expect([issue?.path.join("."), issue?.message]).toEqual(["from", "from and to must be calendar dates, YYYY-MM-DD"]);
  });

  it.each([
    ["from alone", { from: "2026-12-01" }, "from and to come together, or neither"],
    ["to alone", { to: "2026-12-07" }, "from and to come together, or neither"],
    ["to before from", { from: "2026-12-07", to: "2026-12-06" }, "to must be from or one of the 6 days after it"],
    ["eight days", { from: "2026-12-01", to: "2026-12-08" }, "to must be from or one of the 6 days after it"],
    ["seven days across a year", { from: "2026-12-28", to: "2027-01-04" }, "to must be from or one of the 6 days after it"],
  ])("refuses %s as a whole", (_case, query, message) => {
    // Act
    const issue = noticePlacesRequest.safeParse(query).error?.issues[0];

    // Assert
    expect([issue?.path.join("."), issue?.message]).toEqual(["", message]);
  });
});
