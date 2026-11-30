/**
 * What the day map reads and takes. A notice as the read projects it parses with its schedule passed through unread, and
 * one missing its id, source, article number or title is refused, while a department, a `dupOf` or a schedule may be
 * absent. The route's `date` is a calendar day `YYYY-MM-DD` or absent.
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
  it.each([[{ date: "2026-12-01" }, { date: "2026-12-01" }], [{ date: "2028-02-29" }, { date: "2028-02-29" }], [{}, {}]])("takes %j", (query, parsed) => {
    // Act & Assert
    expect(noticePlacesRequest.parse(query)).toEqual(parsed);
  });

  it.each(["2026-13-01", "2027-02-29", "2026-12-1", "20261201", "tomorrow", ""])("refuses date=%j", (date) => {
    // Act
    const issue = noticePlacesRequest.safeParse({ date }).error?.issues[0];

    // Assert
    expect([issue?.path.join("."), issue?.message]).toEqual(["date", "date must be a calendar date, YYYY-MM-DD"]);
  });
});
