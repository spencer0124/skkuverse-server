/**
 * NoticesLinkPreviewsRepository: the `link_previews` documents the crawler writes, read by their URL keys. What it
 * guards: one `find` on `_id` in the asked URLs with status `ok`, only the key, the status and the two texts, within the hot-read bound,
 * which FakeNoticesLinkPreviewsRepository follows; a document that does not parse is left out and logged by its key.
 */
const toArray = jest.fn();
const find = jest.fn(() => ({ toArray }));

const mockLogger = { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() };
jest.mock("../../infra/logger", () => mockLogger);

jest.mock("../../infra/db", () => ({
  HOT_READ_MAX_TIME_MS: jest.requireActual("../../infra/db").HOT_READ_MAX_TIME_MS,
  getClient: jest.fn(() => ({
    db: jest.fn(() => ({
      collection: (name: string) => (name === "link_previews" ? { find } : {}),
    })),
  })),
}));

import { HOT_READ_MAX_TIME_MS } from "../../infra/db";
import { NoticesLinkPreviewsRepository } from "./notices-link-previews.repository";

const PREVIEW = { _id: "https://a.example/x", status: "ok", title: "A", siteName: "사이트" };

let repository: NoticesLinkPreviewsRepository;

beforeEach(() => {
  jest.clearAllMocks();
  toArray.mockResolvedValue([PREVIEW]);
  repository = new NoticesLinkPreviewsRepository();
});

describe("NoticesLinkPreviewsRepository.listLinkPreviews", () => {
  it("reads the ok previews of the asked URLs in one find, with only the fields the detail uses", async () => {
    // Act
    const previews = await repository.listLinkPreviews(["https://a.example/x", "https://b.example/x"]);

    // Assert
    expect(previews).toEqual([PREVIEW]);
    expect(find).toHaveBeenCalledTimes(1);
    expect(find.mock.calls[0]).toEqual([
      { _id: { $in: ["https://a.example/x", "https://b.example/x"] }, status: "ok" },
      { projection: { _id: 1, status: 1, title: 1, siteName: 1 }, maxTimeMS: HOT_READ_MAX_TIME_MS },
    ]);
  });

  it("leaves out and logs a document that does not parse, and keeps the rest", async () => {
    // Arrange
    toArray.mockResolvedValue([PREVIEW, { _id: "https://b.example/x", title: "B" }, { _id: "https://c.example/x", status: "ok", title: 7 }]);

    // Act
    const previews = await repository.listLinkPreviews(["https://a.example/x"]);

    // Assert
    expect(previews).toEqual([PREVIEW]);
    expect(mockLogger.warn).toHaveBeenCalledWith(
      { event: "notices.link_previews.invalid", count: 2, invalid: ["https://b.example/x: status", "https://c.example/x: title"] },
      expect.any(String),
    );
  });

  it("lets a failed read reach the caller", async () => {
    // Arrange
    toArray.mockRejectedValue(new Error("mongo down"));

    // Act & Assert
    await expect(repository.listLinkPreviews(["https://a.example/x"])).rejects.toThrow("mongo down");
  });
});
