/**
 * NoticesDetailRepository's driver calls: one source's notice by article number, and one notice by its share code,
 * each unless soft-deleted, with the detail projection and the hot-read bound, and the other copies of a cluster, by
 * `dupOf` in the cluster index's order (all of which FakeNoticesDetailRepository follows).
 */
const findOne = jest.fn((..._args: unknown[]) => Promise.resolve(null));
const toArray = jest.fn().mockResolvedValue([]);
const sort = jest.fn(() => ({ toArray }));
const find = jest.fn((..._args: unknown[]) => ({ sort }));

jest.mock("../../infra/db", () => ({
  HOT_READ_MAX_TIME_MS: jest.requireActual("../../infra/db").HOT_READ_MAX_TIME_MS,
  getClient: () => ({ db: () => ({ collection: () => ({ findOne, find }) }) }),
}));

import { ObjectId } from "mongodb";
import { HOT_READ_MAX_TIME_MS } from "../../infra/db";
import { DETAIL_PROJECTION } from "./notices-detail.query";
import { NoticesDetailRepository } from "./notices-detail.repository";

describe("NoticesDetailRepository.findNotice", () => {
  it("reads the notice by source and numeric article number, leaving out a soft-deleted one", async () => {
    // Act
    const doc = await new NoticesDetailRepository().findNotice("skku-notice02", 140482);

    // Assert
    expect(doc).toBeNull();
    expect(findOne.mock.calls[0]).toEqual([
      { sourceId: "skku-notice02", articleNo: 140482, isDeleted: { $ne: true } },
      { projection: DETAIL_PROJECTION, maxTimeMS: HOT_READ_MAX_TIME_MS },
    ]);
  });

  it("projects the Markdown body only, never the HTML or plain-text bodies or the hashes", () => {
    // Assert
    expect(Object.keys(DETAIL_PROJECTION)).toContain("cleanMarkdown");
    expect(Object.keys(DETAIL_PROJECTION).filter((key) => ["content", "cleanHtml", "contentText", "contentHash", "isDeleted"].includes(key))).toEqual([]);
  });

  it("projects the share code and the legacy-shared flag, which an inclusion list leaves out until it is told", () => {
    // Assert
    expect(DETAIL_PROJECTION).toMatchObject({ shareCode: 1, legacyShared: 1 });
  });
});

describe("NoticesDetailRepository.findNoticeByShareCode", () => {
  it("reads the notice by its share code, leaving out a soft-deleted one", async () => {
    // Act
    const doc = await new NoticesDetailRepository().findNoticeByShareCode("Ab3-_xYz");

    // Assert
    expect(doc).toBeNull();
    expect(findOne.mock.calls.at(-1)).toEqual([
      { shareCode: "Ab3-_xYz", isDeleted: { $ne: true } },
      { projection: DETAIL_PROJECTION, maxTimeMS: HOT_READ_MAX_TIME_MS },
    ]);
  });
});

describe("NoticesDetailRepository.listCopies", () => {
  it("reads the undeleted notices that share the cluster's dupOf, leaving the notice itself out, by source and id", async () => {
    // Arrange
    const dupOf = new ObjectId("66a1b2c3d4e5f6a7b8c9d0e1");
    const self = new ObjectId("66a1b2c3d4e5f6a7b8c9d0e2");
    toArray.mockResolvedValueOnce([{ sourceId: "skku-notice03", articleNo: 7, date: "2026-10-15", sourceUrl: "https://www.skku.edu/y" }]);

    // Act
    const copies = await new NoticesDetailRepository().listCopies(dupOf, self);

    // Assert
    expect(copies).toEqual([{ sourceId: "skku-notice03", articleNo: 7, date: "2026-10-15", sourceUrl: "https://www.skku.edu/y" }]);
    expect(find.mock.calls[0]).toEqual([
      { dupOf, _id: { $ne: self }, isDeleted: { $ne: true } },
      { projection: { _id: 0, sourceId: 1, articleNo: 1, date: 1, sourceUrl: 1 }, maxTimeMS: HOT_READ_MAX_TIME_MS },
    ]);
    expect(sort).toHaveBeenCalledWith({ sourceId: 1, _id: 1 });
  });
});
