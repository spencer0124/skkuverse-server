/**
 * The v2 detail: the fields the detail screen reads, a missing view count as 0, a missing body as null, attachments as
 * name and url without the proxy's referer, `isEdited` once the content has changed, and the schedule and blocks it is
 * given beside them, the other copies of its cluster, and each link of the refs with its preview or null. Nothing of
 * the summary, the edit history, the hashes or the stored id reaches the wire. The share URL is the origin it is
 * given and the stored share code, and a notice with no code is refused. The public answer is the whole detail as
 * `full`, or only the title and the board page as `card`.
 */
import { ObjectId } from "mongodb";
import type { NoticeBlocks } from "../../blocks/notices-blocks.types";
import type { NoticeDetailRow } from "../../detail/notices-detail.document";
import type { LinkPreview } from "../../link-previews/notices-link-previews.types";
import { noticesConfig } from "../../notices.config";
import { toDetailV2, toPublicCard, toPublicFull } from "./notices-v2-detail.mapper";

const ROW: NoticeDetailRow = {
  _id: new ObjectId("66a1b2c3d4e5f6a7b8c9d0e1"),
  sourceId: "skku-notice02",
  articleNo: 140482,
  title: "제목",
  date: "2026-10-14",
  sourceUrl: "https://www.skku.edu/x",
  crawledAt: new Date("2026-10-14T05:30:10.676Z"),
  shareCode: "Ab3-_xYz",
};
const NO_BLOCKS: NoticeBlocks = { brief: null, audience: null, refs: null };
const { sourceById } = noticesConfig;
const NO_PREVIEWS: ReadonlyMap<string, LinkPreview> = new Map();
const WEB_ORIGIN_UNDER_TEST = "https://web.example.test";

describe("toDetailV2", () => {
  it("serves defaults for every optional field the crawler may leave out", () => {
    // Act & Assert
    expect(toDetailV2({ doc: ROW, schedule: null, blocks: NO_BLOCKS }, { previews: NO_PREVIEWS, copies: [], sourceById, webOrigin: WEB_ORIGIN_UNDER_TEST })).toEqual({
      sourceId: "skku-notice02",
      articleNo: 140482,
      title: "제목",
      department: null,
      date: "2026-10-14",
      views: 0,
      sourceUrl: "https://www.skku.edu/x",
      isEdited: false,
      contentMarkdown: null,
      attachments: [],
      schedule: null,
      brief: null,
      audience: null,
      refs: null,
      alsoPostedOn: [],
      shareUrl: "https://web.example.test/p/notices/Ab3-_xYz",
    });
  });

  it("serves each copy with its board's name from the source config, its posting date and its page", () => {
    // Arrange
    const copies = [
      { sourceId: "skku-notice03", articleNo: 7, date: "2026-10-15", sourceUrl: "https://www.skku.edu/y", title: "not served" },
      { sourceId: "skku-main", articleNo: 142349, date: "2026-10-14 09:30", sourceUrl: "https://www.skku.edu/z" },
    ];

    // Act
    const detail = toDetailV2({ doc: ROW, schedule: null, blocks: NO_BLOCKS }, { previews: NO_PREVIEWS, copies, sourceById, webOrigin: WEB_ORIGIN_UNDER_TEST });

    // Assert
    expect(detail.alsoPostedOn).toEqual([
      { sourceId: "skku-notice03", articleNo: 7, sourceName: "성균관대_통합(입학)", date: "2026-10-15", sourceUrl: "https://www.skku.edu/y" },
      { sourceId: "skku-main", articleNo: 142349, sourceName: "학부통합(학사)", date: "2026-10-14 09:30", sourceUrl: "https://www.skku.edu/z" },
    ]);
  });

  it("refuses a copy whose source the config does not know instead of naming it with a guess", () => {
    // Arrange
    const copies = [{ sourceId: "no-such-board", articleNo: 1, date: "2026-10-15", sourceUrl: "https://www.skku.edu/y" }];

    // Act & Assert
    expect(() => toDetailV2({ doc: ROW, schedule: null, blocks: NO_BLOCKS }, { previews: NO_PREVIEWS, copies, sourceById, webOrigin: WEB_ORIGIN_UNDER_TEST })).toThrow("no-such-board");
  });

  it("serves the stored body, department and views, and attachments as name and url alone", () => {
    // Arrange
    const doc: NoticeDetailRow = {
      ...ROW,
      department: "학부통합(학사)",
      views: 77,
      cleanMarkdown: "본문",
      attachments: [{ name: "a.pdf", url: "https://www.skku.edu/a.pdf", referer: "https://www.skku.edu/x" }],
    };

    // Act
    const detail = toDetailV2({ doc, schedule: null, blocks: NO_BLOCKS }, { previews: NO_PREVIEWS, copies: [], sourceById, webOrigin: WEB_ORIGIN_UNDER_TEST });

    // Assert
    expect(detail).toMatchObject({ department: "학부통합(학사)", views: 77, contentMarkdown: "본문", attachments: [{ name: "a.pdf", url: "https://www.skku.edu/a.pdf" }] });
    expect(Object.keys(detail.attachments[0]!)).toEqual(["name", "url"]);
  });

  it.each([
    [undefined, false],
    [0, false],
    [1, true],
    [5, true],
  ])("reads an edit count of %j as isEdited %j, and serves no count", (editCount, isEdited) => {
    // Act
    const detail = toDetailV2({ doc: { ...ROW, editCount }, schedule: null, blocks: NO_BLOCKS }, { previews: NO_PREVIEWS, copies: [], sourceById, webOrigin: WEB_ORIGIN_UNDER_TEST });

    // Assert
    expect(detail.isEdited).toBe(isEdited);
    expect(detail).not.toHaveProperty("editCount");
    expect(detail).not.toHaveProperty("editInfo");
  });

  it("serves the schedule and the blocks it is given", () => {
    // Arrange
    const blocks: NoticeBlocks = {
      brief: { language: "ko", bullets: [{ text: "요약" }], version: "brief-2" },
      audience: null,
      refs: { links: [], phones: [{ value: "02-740-1722" }], emails: [], version: "refs-2" },
    };

    // Act
    const detail = toDetailV2({ doc: ROW, schedule: [], blocks }, { previews: NO_PREVIEWS, copies: [], sourceById, webOrigin: WEB_ORIGIN_UNDER_TEST });

    // Assert
    expect([detail.brief, detail.audience, detail.refs, detail.schedule]).toEqual([blocks.brief, null, blocks.refs, []]);
  });
});

describe("toDetailV2, the links of the refs", () => {
  const refs = {
    links: [
      { url: "https://forms.gle/MPL67yBXabiokje77", domain: "forms.gle" },
      { url: "www.example.com/apply", domain: "example.com" },
    ],
    phones: [{ value: "02-740-1722" }],
    emails: [],
    version: "refs-3",
  };

  it("serves each link with its preview by URL, or null, and keeps the rest of the refs as it is", () => {
    // Arrange
    const previews = new Map([["https://forms.gle/MPL67yBXabiokje77", { title: "참가 신청", siteName: "Google Forms" }]]);

    // Act
    const detail = toDetailV2({ doc: ROW, schedule: null, blocks: { ...NO_BLOCKS, refs } }, { previews, copies: [], sourceById, webOrigin: WEB_ORIGIN_UNDER_TEST });

    // Assert
    expect(detail.refs).toEqual({
      links: [
        { url: "https://forms.gle/MPL67yBXabiokje77", domain: "forms.gle", preview: { title: "참가 신청", siteName: "Google Forms" } },
        { url: "www.example.com/apply", domain: "example.com", preview: null },
      ],
      phones: [{ value: "02-740-1722" }],
      emails: [],
      version: "refs-3",
    });
  });

  it("serves null refs as null, whatever previews it is given", () => {
    // Act & Assert
    expect(toDetailV2({ doc: ROW, schedule: null, blocks: NO_BLOCKS }, { previews: new Map([["https://forms.gle/x", { title: "t", siteName: null }]]), copies: [], sourceById, webOrigin: WEB_ORIGIN_UNDER_TEST }).refs).toBeNull();
  });
});

describe("toDetailV2, the share URL", () => {
  it("is the origin it is given, `/p/notices/` and the stored share code", () => {
    // Act
    const detail = toDetailV2({ doc: { ...ROW, shareCode: "q9_-Zz01" }, schedule: null, blocks: NO_BLOCKS }, { previews: NO_PREVIEWS, copies: [], sourceById, webOrigin: "https://other.example.test" });

    // Assert
    expect(detail.shareUrl).toBe("https://other.example.test/p/notices/q9_-Zz01");
  });

  it.each([[undefined], [""]])("refuses a notice whose share code is %j instead of serving a link to it", (shareCode) => {
    // Arrange
    const doc = { ...ROW, shareCode } as unknown as NoticeDetailRow;

    // Act & Assert
    expect(() => toDetailV2({ doc, schedule: null, blocks: NO_BLOCKS }, { previews: NO_PREVIEWS, copies: [], sourceById, webOrigin: WEB_ORIGIN_UNDER_TEST })).toThrow("share code");
  });
});

describe("toPublicCard", () => {
  it("serves the title and the board page of the notice, and nothing else it stores", () => {
    // Arrange
    const doc: NoticeDetailRow = { ...ROW, department: "학부통합(학사)", views: 77, cleanMarkdown: "본문", attachments: [{ name: "a.pdf", url: "https://www.skku.edu/a.pdf" }], legacyShared: false };

    // Act
    const card = toPublicCard(doc);

    // Assert
    expect(card).toEqual({ access: "card", notice: { title: "제목", sourceUrl: "https://www.skku.edu/x" } });
  });
});

describe("toPublicFull", () => {
  it("serves the detail it is given beside access full", () => {
    // Arrange
    const detail = toDetailV2({ doc: ROW, schedule: null, blocks: NO_BLOCKS }, { previews: NO_PREVIEWS, copies: [], sourceById, webOrigin: WEB_ORIGIN_UNDER_TEST });

    // Act
    const full = toPublicFull(detail);

    // Assert
    expect(full).toEqual({ access: "full", notice: detail });
  });
});
