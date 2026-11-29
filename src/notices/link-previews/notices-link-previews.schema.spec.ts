/**
 * storedLinkPreview: the server's reader of a `link_previews` document the crawler writes (one per link URL, keyed by
 * that URL). It keeps the key, the status and the two texts, strips the rest, and refuses a document with no string key
 * or no status. A text that is null or absent parses: only an `ok` preview with a title is ever served.
 */
import { storedLinkPreview } from "./notices-link-previews.schema";

const STORED = {
  _id: "https://forms.gle/MPL67yBXabiokje77",
  url: "https://forms.gle/MPL67yBXabiokje77",
  finalUrl: "https://docs.google.com/forms/d/e/1/viewform",
  title: "오키나와 비교 인문 기행 참가 신청",
  siteName: "Google Forms",
  status: "ok",
  reason: null,
  fetchedAt: "2026-11-28T14:00:00.000Z",
  attempts: 1,
};

describe("storedLinkPreview", () => {
  it("parses a stored document to its key, status and texts, and strips what the server never reads", () => {
    // Act & Assert
    expect(storedLinkPreview.parse(STORED)).toEqual({ _id: STORED._id, status: "ok", title: STORED.title, siteName: "Google Forms" });
  });

  it.each([
    ["a generic preview", { status: "generic", reason: "site_name" }],
    ["a failed preview, whose texts are null", { status: "failed", title: null, siteName: null, finalUrl: null, reason: "timeout" }],
    ["a status the crawler adds later", { status: "pending" }],
    ["no site name", { siteName: undefined }],
  ])("parses %s", (_case, patch) => {
    // Act & Assert
    expect(storedLinkPreview.safeParse({ ...STORED, ...patch }).success).toBe(true);
  });

  it.each([
    ["no key", { _id: undefined }],
    ["a key that is not a string", { _id: 7 }],
    ["no status", { status: undefined }],
    ["a title that is not a string", { title: 7 }],
  ])("refuses a document with %s", (_case, patch) => {
    // Act & Assert
    expect(storedLinkPreview.safeParse({ ...STORED, ...patch }).success).toBe(false);
  });
});
