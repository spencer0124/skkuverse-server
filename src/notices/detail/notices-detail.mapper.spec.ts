/**
 * The detail response: the Markdown body as contentMarkdown (null when the crawler has none), attachments with a
 * referer only when stored, an edit history only once edited, the full summary only once summarized, and every
 * stored time as the ISO string JSON writes, and the schedule and the brief, audience and refs it is given beside them,
 * null when there is none. Its summary comes from the stored fields alone. The released schedule keeps its single place
 * and leaves out `places`, which only the v2 detail serves.
 */
import { ObjectId } from "mongodb";
import type { NoticeBlocks } from "../blocks/notices-blocks.types";
import type { NoticeDoc } from "../notices.document";
import { toSummaryFull, toDetailItem, toReleasedSchedule } from "./notices-detail.mapper";

const ID = new ObjectId("66a1b2c3d4e5f6a7b8c9d0e1");
const BASE: NoticeDoc = {
  _id: ID,
  sourceId: "skku-notice02",
  articleNo: 140482,
  title: "제목",
  date: "2026-10-14",
  crawledAt: new Date("2026-10-14T05:30:10.676Z"),
  sourceUrl: "https://www.skku.edu/x",
};

const NO_BLOCKS: NoticeBlocks = { brief: null, audience: null, refs: null };

describe("toDetailItem", () => {
  it("serves defaults for every optional field the crawler may leave out", () => {
    // Act & Assert
    expect(toDetailItem(BASE, null, NO_BLOCKS)).toEqual({
      id: ID.toHexString(),
      sourceId: "skku-notice02",
      articleNo: 140482,
      title: "제목",
      category: null,
      author: null,
      department: null,
      date: "2026-10-14",
      views: 0,
      contentMarkdown: null,
      attachments: [],
      sourceUrl: "https://www.skku.edu/x",
      lastModified: null,
      crawledAt: "2026-10-14T05:30:10.676Z",
      editInfo: null,
      summary: null,
      schedule: null,
      brief: null,
      audience: null,
      refs: null,
    });
  });

  it("serves the stored summary, and none for a notice that is not summarized", () => {
    // Arrange
    const stored = { ...BASE, summaryAt: new Date("2026-10-14T06:00:00Z"), summaryOneLiner: "한 줄", summaryType: "event" };

    // Act
    const item = toDetailItem(stored, null, NO_BLOCKS);

    // Assert
    expect(item.summary).toEqual(toSummaryFull(stored));
    expect(item.summary?.oneLiner).toBe("한 줄");
    expect(toDetailItem(BASE, null, NO_BLOCKS).summary).toBeNull();
  });

  it("keeps a referer only when stored, and the edit history once edited", () => {
    // Act
    const item = toDetailItem({
      ...BASE,
      cleanMarkdown: "**본문**",
      attachments: [{ name: "a.pdf", url: "https://x/a.pdf", referer: "https://x/" }, { name: "b.pdf", url: "https://x/b.pdf" }],
      editCount: 1,
      editHistory: [{ detectedAt: new Date("2026-10-13T02:00:08.400Z"), contentChanged: true }],
      lastModified: "2026-10-14",
    }, null, NO_BLOCKS);

    // Assert
    expect(item).toMatchObject({
      contentMarkdown: "**본문**",
      attachments: [{ name: "a.pdf", url: "https://x/a.pdf", referer: "https://x/" }, { name: "b.pdf", url: "https://x/b.pdf" }],
      editInfo: { count: 1, history: [{ detectedAt: "2026-10-13T02:00:08.400Z", contentChanged: true }] },
      lastModified: "2026-10-14",
    });
    expect(item.attachments[1]).not.toHaveProperty("referer");
  });
});

describe("toDetailItem, the schedule", () => {
  it("serves the schedule items it is given, and changes no other field", () => {
    // Arrange
    const schedule = [{ id: "D1", title: "설명회", status: "scheduled" as const, start: { date: "2026-11-10" }, occurrences: [{ start: { date: "2026-11-10" } }], omittedCount: 0 }];

    // Act
    const withSchedule = toDetailItem(BASE, schedule, NO_BLOCKS);

    // Assert
    expect(withSchedule.schedule).toEqual(schedule);
    expect({ ...withSchedule, schedule: null }).toEqual(toDetailItem(BASE, null, NO_BLOCKS));
  });
});

describe("toReleasedSchedule", () => {
  it("leaves out places on every item and part and keeps the rest, the single place included", () => {
    // Arrange
    const hall = { text: "경영관", name: "경영관 33", mapTarget: { skkuId: 12, spaceCd: null } };
    const library = { text: "국회도서관", name: null, mapTarget: null };
    const base = { title: "설명회", status: "scheduled" as const, start: { date: "2026-11-10" }, occurrences: [{ start: { date: "2026-11-10" } }], omittedCount: 0 };
    const schedule = [
      { ...base, id: "D1", place: hall, places: [hall, library], parts: [{ ...base, id: "P1", place: library, places: [library] }] },
      { ...base, id: "D2", places: [] },
    ];

    // Act
    const released = toReleasedSchedule(schedule);

    // Assert
    expect(released).toEqual([
      { ...base, id: "D1", place: hall, parts: [{ ...base, id: "P1", place: library }] },
      { ...base, id: "D2" },
    ]);
  });

  it("keeps a missing schedule null", () => {
    // Act & Assert
    expect(toReleasedSchedule(null)).toBeNull();
  });
});

describe("toDetailItem, the blocks", () => {
  it("serves the brief, audience and refs it is given, and changes no other field", () => {
    // Arrange
    const blocks: NoticeBlocks = {
      brief: { language: "ko", bullets: [{ text: "신청해요." }], version: "brief-2" },
      audience: { level: { include: ["grad"] }, status: { include: [], exclude: ["leave"] }, version: "audience-1" },
      refs: { links: [], phones: [{ value: "02-740-1722" }], emails: [], version: "refs-2" },
    };

    // Act
    const withBlocks = toDetailItem(BASE, null, blocks);

    // Assert
    expect([withBlocks.brief, withBlocks.audience, withBlocks.refs]).toEqual([blocks.brief, blocks.audience, blocks.refs]);
    expect({ ...withBlocks, ...NO_BLOCKS }).toEqual(toDetailItem(BASE, null, NO_BLOCKS));
  });
});

describe("toSummaryFull", () => {
  it("is null before the summary lands, and passes the ai's arrays through with an unknown type as informational", () => {
    // Arrange
    const summarized = { ...BASE, summaryAt: new Date("2026-10-14T06:00:00Z"), summaryType: "new-kind", summaryPeriods: [{ label: "x", startTime: undefined }] };

    // Act & Assert
    expect(toSummaryFull(BASE)).toBeNull();
    expect(toSummaryFull(summarized)).toEqual({
      text: null,
      oneLiner: null,
      type: "informational",
      periods: [{ label: "x", startTime: undefined }],
      locations: [],
      details: null,
      model: null,
      generatedAt: "2026-10-14T06:00:00.000Z",
    });
  });
});
