/**
 * NoticesLinkPreviewsService over FakeNoticesLinkPreviewsRepository: the previews of a notice's links come from one
 * batched read of the distinct URLs, only a served preview is returned, no URL means no read, the URLs asked for are
 * capped, and a failed read costs the previews and nothing else: an empty answer and a `notices.link_previews.unavailable`
 * log, never an error.
 *
 * src/infra/logger.ts is mocked.
 */
const mockLogger = { info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() };
jest.mock("../../infra/logger", () => mockLogger);

import { FakeNoticesLinkPreviewsRepository } from "../../../__tests__/helpers/fakes/notices/notices-link-previews.repository.fake";
import { asReal } from "../../../__tests__/helpers/fakes/public-of";
import { logText } from "../../../__tests__/helpers/log-text";
import { MAX_PREVIEW_URLS } from "./notices-link-previews.constants";
import type { NoticesLinkPreviewsRepository } from "./notices-link-previews.repository";
import { NoticesLinkPreviewsService } from "./notices-link-previews.service";

let repository: FakeNoticesLinkPreviewsRepository;
let service: NoticesLinkPreviewsService;

beforeEach(() => {
  jest.clearAllMocks();
  repository = new FakeNoticesLinkPreviewsRepository();
  service = new NoticesLinkPreviewsService(asReal<NoticesLinkPreviewsRepository>(repository));
});

describe("NoticesLinkPreviewsService.describeLinkPreviews", () => {
  it("reads the distinct URLs once and returns only the served previews, by URL", async () => {
    // Arrange
    repository.docs = [
      { _id: "https://a.example/x", status: "ok", title: "A", siteName: "사이트" },
      { _id: "https://b.example/x", status: "generic", title: "B" },
      { _id: "https://c.example/x", status: "failed", title: null },
      { _id: "https://z.example/x", status: "ok", title: "Z" },
    ];

    // Act
    const previews = await service.describeLinkPreviews(["https://a.example/x", "https://b.example/x", "https://c.example/x", "https://a.example/x", "https://none.example/x"]);

    // Assert
    expect(repository.reads).toEqual([["https://a.example/x", "https://b.example/x", "https://c.example/x", "https://none.example/x"]]);
    expect([...previews]).toEqual([["https://a.example/x", { title: "A", siteName: "사이트" }]]);
    expect(mockLogger.warn).not.toHaveBeenCalled();
  });

  it("leaves out a stored document that does not parse, as the read does", async () => {
    // Arrange
    repository.docs = [{ _id: "https://a.example/x", status: "ok", title: 7 as unknown as string }, { _id: "https://b.example/x", status: "ok", title: "B" }];

    // Act
    const previews = await service.describeLinkPreviews(["https://a.example/x", "https://b.example/x"]);

    // Assert
    expect([...previews.keys()]).toEqual(["https://b.example/x"]);
  });

  it("makes no read for a notice with no link", async () => {
    // Act
    const previews = await service.describeLinkPreviews([]);

    // Assert
    expect(previews.size).toBe(0);
    expect(repository.reads).toEqual([]);
  });

  it("asks for no more than MAX_PREVIEW_URLS URLs, the first ones", async () => {
    // Arrange
    const urls = Array.from({ length: MAX_PREVIEW_URLS + 5 }, (_unused, index) => `https://site${index}.example/x`);

    // Act
    await service.describeLinkPreviews(urls);

    // Assert
    expect(repository.reads).toEqual([urls.slice(0, MAX_PREVIEW_URLS)]);
  });

  it("answers no previews and logs, instead of failing, when the read fails", async () => {
    // Arrange
    repository.failure = new Error("mongo down");

    // Act
    const previews = await service.describeLinkPreviews(["https://a.example/x", "https://b.example/x"]);

    // Assert
    expect(previews.size).toBe(0);
    expect(logText(mockLogger.warn.mock.calls[0])).toContain("notices.link_previews.unavailable");
    expect(mockLogger.warn).toHaveBeenCalledWith(expect.objectContaining({ event: "notices.link_previews.unavailable", count: 2 }), expect.any(String));
  });
});
