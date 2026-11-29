/**
 * Which stored link previews the detail serves: only one the crawler read successfully (`ok`) that has a title. A
 * generic page, a failed fetch, a status the crawler adds later and an empty title are served as no preview.
 */
import { isServedPreview } from "./notices-link-previews.rules";

describe("isServedPreview", () => {
  it.each([
    ["an ok preview with a title", { _id: "u", status: "ok", title: "제목", siteName: "사이트" }, true],
    ["an ok preview with no site name", { _id: "u", status: "ok", title: "제목" }, true],
    ["an ok preview with an empty title", { _id: "u", status: "ok", title: "" }, false],
    ["an ok preview with a null title", { _id: "u", status: "ok", title: null }, false],
    ["a generic preview", { _id: "u", status: "generic", title: "제목" }, false],
    ["a failed preview", { _id: "u", status: "failed", title: null }, false],
    ["a status the crawler adds later", { _id: "u", status: "pending", title: "제목" }, false],
  ])("is %s: %j", (_case, doc, expected) => {
    // Act & Assert
    expect(isServedPreview(doc)).toBe(expected);
  });
});
