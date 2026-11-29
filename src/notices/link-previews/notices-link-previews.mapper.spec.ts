/**
 * The previews the detail serves, by link URL: each served document as its title and site name, a missing or empty
 * site name as null, a document that is not served left out, and the last of two documents for one URL kept.
 */
import { toLinkPreviews } from "./notices-link-previews.mapper";

describe("toLinkPreviews", () => {
  it("maps each served document to its title and site name by URL, and leaves out the others", () => {
    // Act
    const previews = toLinkPreviews([
      { _id: "https://a.example/x", status: "ok", title: "A", siteName: "사이트" },
      { _id: "https://b.example/x", status: "generic", title: "B", siteName: null },
      { _id: "https://c.example/x", status: "failed", title: null, siteName: null },
      { _id: "https://d.example/x", status: "ok", title: "D" },
      { _id: "https://e.example/x", status: "ok", title: "E", siteName: "" },
    ]);

    // Assert
    expect([...previews]).toEqual([
      ["https://a.example/x", { title: "A", siteName: "사이트" }],
      ["https://d.example/x", { title: "D", siteName: null }],
      ["https://e.example/x", { title: "E", siteName: null }],
    ]);
  });

  it("is empty for no documents", () => {
    // Act & Assert
    expect(toLinkPreviews([]).size).toBe(0);
  });
});
