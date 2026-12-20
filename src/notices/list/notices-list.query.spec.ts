/** ADR 0007. */
import { ObjectId } from "mongodb";
import { toCursorFilter, toNoticeListFilter } from "./notices-list.query";

const OID = "66a1b2c3d4e5f6a7b8c9d0e1";
const ISO = "2026-04-01T00:00:00.000Z";

describe("toCursorFilter", () => {
  it("pages on (date, _id) only — never on crawledAt", () => {
    const filter = toCursorFilter({ d: "2026-04-01", c: ISO, i: OID });

    expect(filter).toEqual({
      $or: [
        { date: { $lt: "2026-04-01" } },
        { date: "2026-04-01", _id: { $lt: new ObjectId(OID) } },
      ],
    });
    expect(JSON.stringify(filter)).not.toContain("crawledAt");
  });

  it("ignores a legacy `c` rather than letting it narrow the page", () => {
    const withC = toCursorFilter({ d: "2026-04-01", c: ISO, i: OID });

    const withoutC = toCursorFilter({ d: "2026-04-01", i: OID });

    expect(withC).toEqual(withoutC);
  });
});

describe("toNoticeListFilter", () => {
  const START = "2026-01-01";

  it("matches a search word in the title or in the text of any stored brief bullet, and in no other field", () => {
    const filter = toNoticeListFilter("skku-notice02", { limit: 20, cursor: null, q: "장학" }, START);

    const pattern = { $regex: "장학", $options: "i" };
    expect(filter.$and).toContainEqual({
      $or: [{ title: pattern }, { "brief.bullets.text": pattern }],
    });
  });

  it("adds only the start-date floor when the read names no cursor or search", () => {
    const filter = toNoticeListFilter("skku-notice02", { limit: 20, cursor: null }, START);

    expect(filter.$and).toEqual([{ date: { $gte: START } }]);
  });
});
