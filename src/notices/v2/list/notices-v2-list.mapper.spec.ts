/**
 * The v2 list item and page: a row is cut to the fields the app reads, a missing view count reads as 0 and a department
 * the crawler stored as "" or left out reads as null; the first body image is the read's first capture with the notice's
 * source URL as its referer, and null with no match; the list title is the stored one's text, or null; the page keeps
 * its cursor and `hasMore`. Nothing of the summary, the flags or the stored id reaches the item.
 */
import { ObjectId } from "mongodb";
import type { NoticeListRow } from "../../list/notices-list.document";
import { toListItemV2, toListV2 } from "./notices-v2-list.mapper";

const STORED_SUMMARY = { summaryAt: new Date("2026-10-14T06:00:00Z"), summaryOneLiner: "한 줄" };

const ROW: NoticeListRow = Object.assign({
  _id: new ObjectId("66a1b2c3d4e5f6a7b8c9d0e1"),
  sourceId: "skku-notice02",
  articleNo: 140482,
  title: "제목",
  date: "2026-10-14",
  sourceUrl: "https://www.skku.edu/x",
  crawledAt: new Date("2026-10-14T05:30:10.676Z"),
  category: "행사",
  author: "작성자",
  department: "학부통합(학사)",
  views: 41,
  contentHash: "h",
  editCount: 3,
}, STORED_SUMMARY);

describe("toListItemV2", () => {
  it("keeps the source, article, title, department, date, views and image, and nothing else of the row", () => {
    // Act & Assert
    expect(toListItemV2(ROW)).toEqual({ sourceId: "skku-notice02", articleNo: 140482, title: "제목", listTitle: null, department: "학부통합(학사)", date: "2026-10-14", views: 41, image: null });
  });

  it("serves the text of the stored list title as listTitle, and null for a row with none or one of another version", () => {
    // Arrange
    const current = { text: "장학생 선발", version: "listTitle-1" };

    // Act & Assert
    expect([
      toListItemV2({ ...ROW, listTitle: current }).listTitle,
      toListItemV2({ ...ROW, listTitle: { ...current, version: "listTitle-2" } }).listTitle,
      toListItemV2(ROW).listTitle,
    ]).toEqual(["장학생 선발", null, null]);
  });

  it("serves the first capture of the image match with the row's source URL as its referer", () => {
    // Arrange
    const firstImage = { match: "![](https://www.skku.edu/a.png", idx: 12, captures: ["https://www.skku.edu/a.png"] };

    // Act & Assert
    expect(toListItemV2({ ...ROW, firstImage }).image).toEqual({ url: "https://www.skku.edu/a.png", referer: "https://www.skku.edu/x" });
  });

  it.each([[undefined], [null]])("serves a first image of %j as null", (firstImage) => {
    // Act & Assert
    expect(toListItemV2({ ...ROW, firstImage }).image).toBeNull();
  });

  it.each([[undefined], [null], [""]])("reads a department of %j as null", (department) => {
    // Act & Assert
    expect(toListItemV2({ ...ROW, department }).department).toBeNull();
  });

  it("reads a missing view count as 0, and keeps a stored date with its minute as stored", () => {
    // Act & Assert
    expect(toListItemV2({ ...ROW, views: undefined, date: "2026-07-21 11:15" })).toMatchObject({ views: 0, date: "2026-07-21 11:15" });
  });
});

describe("toListV2", () => {
  it("maps each row of the page and keeps its cursor and hasMore", () => {
    // Act
    const list = toListV2({ items: [ROW, { ...ROW, articleNo: 2 }], nextCursor: "abc", hasMore: true });

    // Assert
    expect(list.notices.map((notice) => notice.articleNo)).toEqual([140482, 2]);
    expect([list.nextCursor, list.hasMore]).toEqual(["abc", true]);
  });
});
