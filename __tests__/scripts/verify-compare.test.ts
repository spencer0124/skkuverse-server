const { compareMoment, differenceDigest, groupDifferences, judge, toRecord } = require("../../scripts/verify/compare");

const JSON_TYPE = "application/json; charset=utf-8";

function record(body: unknown, headers: Record<string, string> = {}, status = 200) {
  return toRecord({
    status,
    headers: new Headers({ "content-type": JSON_TYPE, "cache-control": "public, max-age=60", etag: 'W/"1-a"', ...headers }),
    text: JSON.stringify(body),
  });
}

const PLAN = [{ route: "shuttles/:id", path: "shuttles/a" }];

function compare(base: unknown, current: unknown, plan = PLAN) {
  const records = (value: unknown) => Object.fromEntries(plan.map(({ path }) => [`ko ${path}`, value]));
  return compareMoment({ moment: "copy", plan, base: records(base), current: records(current) });
}

describe("toRecord", () => {
  it("keeps every header except the ones that differ on every request", () => {
    const { headers } = record({}, {
      date: "Fri, 25 Dec 2026 00:00:00 GMT",
      "x-request-id": "r-1",
      "x-response-time": "3ms",
      "content-length": "2",
      connection: "keep-alive",
      "content-security-policy": "default-src 'self'",
      "content-disposition": "attachment",
    });

    expect(Object.keys(headers).sort()).toEqual(["cache-control", "content-disposition", "content-security-policy", "content-type", "etag"]);
  });
});

describe("compareMoment", () => {
  it("finds nothing between two equal responses", () => {
    expect(compare(record({ a: [1] }), record({ a: [1] }))).toEqual({ differences: [], unchecked: [] });
  });

  it("names the route, path, language, moment, field, before and after of a changed value", () => {
    const { differences } = compare(record({ stops: [{ minutes: 12 }] }), record({ stops: [{ minutes: 0 }] }));

    expect(differences).toEqual([
      { route: "shuttles/:id", path: "shuttles/a", lang: "ko", moment: "copy", at: "body.stops[0].minutes", kind: "changed", before: 12, after: 0 },
    ]);
  });

  it("reports a changed header by name, and the status", () => {
    const { differences } = compare(record({}), record({}, { "cache-control": "no-store" }, 201));

    expect(differences.map(({ at, before, after }: Record<string, unknown>) => ({ at, before, after }))).toEqual([
      { at: "status", before: 200, after: 201 },
      { at: "header cache-control", before: "public, max-age=60", after: "no-store" },
    ]);
  });

  it("reports an etag only when the body is the same, since a changed body changes it", () => {
    const sameBody = compare(record({ a: 1 }), record({ a: 1 }, { etag: 'W/"2-b"' }));
    const changedBody = compare(record({ a: 1 }), record({ a: 2 }, { etag: 'W/"2-b"' }));

    expect(sameBody.differences.map((d: { at: string }) => d.at)).toEqual(["header etag"]);
    expect(changedBody.differences.map((d: { at: string }) => d.at)).toEqual(["body.a"]);
  });

  it("calls a request that errs on both sides unchecked, even when the two errors are equal", () => {
    const error = record({ error: { code: "UNAVAILABLE" } }, {}, 503);

    expect(compare(error, error)).toEqual({ differences: [], unchecked: ["ko shuttles/a answered 503 before and after (copy)"] });
  });

  it("reports an error on one side only as a difference", () => {
    const { differences, unchecked } = compare(record({ a: 1 }), record({ error: {} }, {}, 500));

    expect(unchecked).toEqual([]);
    expect(differences[0]).toMatchObject({ at: "status", before: 200, after: 500 });
  });

  it("refuses a request one side has no response for", () => {
    expect(() => compareMoment({ moment: "copy", plan: PLAN, base: {}, current: { "ko shuttles/a": record({}) } })).toThrow(
      /ko shuttles\/a has no response from the base/,
    );
  });
});

describe("groupDifferences", () => {
  const difference = (path: string, at: string, before: unknown, after: unknown, lang = "ko") => ({
    route: "shuttles/:id",
    path,
    lang,
    moment: "holiday",
    at,
    kind: "changed",
    before,
    after,
  });

  it("puts the same field of many items, requests and languages in one group", () => {
    const groups = groupDifferences([
      difference("shuttles/a", "body.stops[0].minutes", 12, 0),
      difference("shuttles/a", "body.stops[1].minutes", 30, 0),
      difference("shuttles/b", "body.stops[0].minutes", 12, 0, "en"),
    ]);

    expect(groups).toEqual([
      {
        route: "shuttles/:id",
        field: "body.stops[].minutes",
        kind: "changed",
        examples: [
          { before: 12, after: 0 },
          { before: 30, after: 0 },
        ],
        values: 3,
        requests: 2,
        moments: ["holiday"],
        langs: ["ko", "en"],
        sample: "shuttles/a",
      },
    ]);
  });

  it("keeps two fields, and two routes, apart", () => {
    const other = { ...difference("games", "body.stops[0].minutes", 1, 2), route: "games" };

    expect(groupDifferences([difference("shuttles/a", "body.a", 1, 2), difference("shuttles/a", "body.b", 1, 2), other])).toHaveLength(3);
  });
});

describe("differenceDigest", () => {
  const one = { route: "r", path: "p", lang: "ko", moment: "copy", at: "body.a", kind: "changed", before: 1, after: 2 };
  const two = { ...one, at: "body.b" };

  it("is the same for the same differences in another order", () => {
    expect(differenceDigest([one, two])).toBe(differenceDigest([two, one]));
  });

  it.each([
    ["a new difference", [one, two]],
    ["another value", [{ ...one, after: 3 }]],
    ["another moment", [{ ...one, moment: "monday" }]],
  ])("changes with %s", (_case, differences) => {
    expect(differenceDigest(differences)).not.toBe(differenceDigest([one]));
  });
});

describe("judge", () => {
  const difference = { route: "r", path: "p", lang: "ko", moment: "copy", at: "body.a", kind: "changed", before: 1, after: 2 };
  const clean = { differences: [], unchecked: [], failures: [], uncompared: [] };

  it("answers same with exit 0 when nothing differs and everything was checked", () => {
    expect(judge(clean)).toMatchObject({ outcome: "same", exitCode: 0 });
  });

  it("answers different with exit 1 and a digest of the differences", () => {
    expect(judge({ ...clean, differences: [difference] })).toMatchObject({ outcome: "different", exitCode: 1, digest: differenceDigest([difference]) });
  });

  it.each([
    ["a failed database read", { failures: ["current code: find on notices failed: bad hint"] }],
    ["a request that errs on both sides", { unchecked: ["ko p answered 503 before and after (copy)"] }],
    ["a route nothing was compared for", { uncompared: ["games/:id"] }],
  ])("answers invalid with exit 2 after %s, whatever else differs", (_case, broken) => {
    const verdict = judge({ ...clean, differences: [difference], ...broken });

    expect(verdict).toMatchObject({ outcome: "invalid", exitCode: 2 });
    expect(verdict.reasons).toHaveLength(1);
  });

  it("passes the exact differences an accept names, with its reason", () => {
    const verdict = judge({ ...clean, differences: [difference] }, { digest: differenceDigest([difference]), reason: "stops carry a roof" });

    expect(verdict).toMatchObject({ outcome: "different", exitCode: 0, accepted: "stops carry a roof" });
  });

  it("fails again when a difference the accept did not name appears", () => {
    const later = { ...difference, at: "body.minutes" };
    const accept = { digest: differenceDigest([difference]), reason: "stops carry a roof" };

    const verdict = judge({ ...clean, differences: [difference, later] }, accept);

    expect(verdict).toMatchObject({ outcome: "different", exitCode: 1 });
    expect(verdict.accepted).toBeUndefined();
  });
});
