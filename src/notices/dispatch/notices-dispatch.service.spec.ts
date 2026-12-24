import { ObjectId } from "mongodb";
import moment from "moment-timezone";

const FIXED_NOW = new Date("2026-05-24T12:00:00Z");
const DO_NOT_FAKE: Array<
  | "setTimeout"
  | "clearTimeout"
  | "setInterval"
  | "clearInterval"
  | "setImmediate"
  | "clearImmediate"
  | "queueMicrotask"
  | "nextTick"
  | "performance"
> = [
  "setTimeout",
  "clearTimeout",
  "setInterval",
  "clearInterval",
  "setImmediate",
  "clearImmediate",
  "queueMicrotask",
  "nextTick",
  "performance",
];

const mockCollection = {
  find: jest.fn(() => ({ toArray: jest.fn().mockResolvedValue([]) })),
  findOneAndUpdate: jest.fn(),
  updateOne: jest.fn().mockResolvedValue({ acknowledged: true }),
};
const mockDb = { collection: jest.fn().mockReturnValue(mockCollection) };
const mockClient = { db: jest.fn().mockReturnValue(mockDb) };

jest.mock("../../infra/db", () => ({
  getClient: jest.fn(() => mockClient),
}));

import type { Clock } from "../../infra/clock";
import config from "../../infra/config";
import logger from "../../infra/logger";
import { noticesConfig } from "../notices.config";
import type { NoticeDoc } from "../notices.document";
import { NoticesDispatchClient } from "./notices-dispatch.client";
import { NoticesDispatchRepository } from "./notices-dispatch.repository";
import { NoticesDispatchService } from "./notices-dispatch.service";
import { FakeNoticesDispatchClient } from "../../../__tests__/helpers/fakes/notices/notices-dispatch.client.fake";
import { FakeNoticesDispatchRepository } from "../../../__tests__/helpers/fakes/notices/notices-dispatch.repository.fake";
import { asReal } from "../../../__tests__/helpers/fakes/public-of";

let service: NoticesDispatchService;
const clock: Clock = { now: () => new Date() };

function makeNotice(extra: Partial<NoticeDoc> = {}): NoticeDoc {
  return {
    _id: new ObjectId(),
    sourceId: "skku-notice02",
    articleNo: 1234,
    title: "공지 제목",
    summaryOneLiner: "한 줄 요약",
    category: "academic",
    aiSummaryAt: new Date("2026-05-04T01:00:00Z"),
    pushedAt: null,
    pushAttempts: 0,
    pushError: null,
    dispatchClaimedAt: null,
    crawledAt: new Date(FIXED_NOW),
    isDeleted: false,
    ...extra,
  } as unknown as NoticeDoc;
}

beforeAll(() => {
  jest.useFakeTimers({ now: FIXED_NOW, doNotFake: DO_NOT_FAKE });
});

afterAll(() => {
  jest.useRealTimers();
});

beforeEach(() => {
  jest.clearAllMocks();
  jest.setSystemTime(FIXED_NOW);
  global.fetch = jest.fn() as unknown as typeof fetch;
  service = new NoticesDispatchService(new NoticesDispatchRepository(), new NoticesDispatchClient(), clock);
});

afterEach(() => {
  delete (global as { fetch?: typeof fetch }).fetch;
});

describe("NoticesDispatchService.dispatchGroup", () => {
  it("records a skip, not a push, and skips fetch when topics are empty (umbrella issue 75)", async () => {
    const notice = makeNotice({ sourceId: "does-not-exist" });

    const out = await service.dispatchGroup([notice]);

    expect(out.result).toBe("skippedNoTopics");
    expect(global.fetch).not.toHaveBeenCalled();
    expect(mockCollection.updateOne).toHaveBeenCalledWith(
      { _id: notice._id },
      { $set: { pushedAt: FIXED_NOW, pushSkippedReason: "no-topic", dispatchClaimedAt: null, pushError: null } },
    );
  });

  it("marks pushedAt, releases lease, and posts the FCM payload on 2xx", async () => {
    (global.fetch as jest.Mock).mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ sent: 5, failed: 0, cleanedUp: 0 }),
    });

    const notice = makeNotice();

    const out = await service.dispatchGroup([notice]);

    expect(out.result).toBe("sent");
    expect(global.fetch).toHaveBeenCalledTimes(1);
    const [url, opts] = (global.fetch as jest.Mock).mock.calls[0];
    expect(url).toBe(config.push.functionUrl);
    expect(opts.method).toBe("POST");
    expect(opts.headers["X-API-Key"]).toBe(config.push.apiKey);
    expect(opts.headers["Content-Type"]).toBe("application/json");
    expect(opts.signal).toBeDefined();
    const sent = JSON.parse(opts.body);
    expect(sent.type).toBe("notice");
    expect(sent.noticeId).toBe(String(notice._id));
    expect(sent.topics).toEqual(expect.arrayContaining(["category:academic"]));
    expect(sent.title_ko).toBe("📢 학사");
    expect(sent.body_ko).toBe(notice.title);
    expect(sent.title_en).toBeNull();
    expect(sent.body_en).toBeNull();
    expect(sent.sourceId).toBe(notice.sourceId);
    expect(sent.articleNo).toBe(String(notice.articleNo));
    expect(sent.category).toBe(notice.category);

    expect(mockCollection.updateOne).toHaveBeenCalledWith(
      { _id: notice._id },
      expect.objectContaining({
        $set: expect.objectContaining({
          pushedAt: expect.any(Date),
          dispatchClaimedAt: null,
          pushError: null,
        }),
        $inc: { pushAttempts: 1 },
      }),
    );
  });

  it("records pushError, releases lease, leaves pushedAt null on 5xx", async () => {
    (global.fetch as jest.Mock).mockResolvedValueOnce({
      ok: false,
      status: 502,
      text: async () => JSON.stringify({ error: "bad gateway" }),
    });

    const notice = makeNotice();

    const out = await service.dispatchGroup([notice]);

    expect(out.result).toBe("failed");

    const update = mockCollection.updateOne.mock.calls[0][1];
    expect(update.$set).toHaveProperty("dispatchClaimedAt", null);
    expect(update.$set.pushError).toMatch(/502/);
    expect(update.$set).not.toHaveProperty("pushedAt");
    expect(update.$inc).toEqual({ pushAttempts: 1 });
  });

  it("treats network errors as failure and releases the lease", async () => {
    (global.fetch as jest.Mock).mockRejectedValueOnce(new Error("ECONNRESET"));

    const notice = makeNotice();

    const out = await service.dispatchGroup([notice]);

    expect(out.result).toBe("failed");
    const update = mockCollection.updateOne.mock.calls[0][1];
    expect(update.$set).toHaveProperty("dispatchClaimedAt", null);
    expect(update.$set.pushError).toMatch(/ECONNRESET/);
    expect(update.$set).not.toHaveProperty("pushedAt");
  });
});

describe("NoticesDispatchService.sweepPending", () => {
  function withSuccessfulFetch() {
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ sent: 1, failed: 0, cleanedUp: 0 }),
    });
  }

  it("returns processed=0 when nothing matches the claim filter", async () => {
    mockCollection.findOneAndUpdate.mockResolvedValue(null);

    const summary = await service.sweepPending("test");

    expect(summary.status).toBe("ok");
    expect(summary.processed).toBe(0);
    expect(summary.sent).toBe(0);
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it("dispatches each claimed row until the queue is empty", async () => {
    withSuccessfulFetch();
    const a = makeNotice();
    const b = makeNotice({ sourceId: "lib-hssc", category: undefined });
    mockCollection.findOneAndUpdate
      .mockResolvedValueOnce(a)
      .mockResolvedValueOnce(b)
      .mockResolvedValue(null);

    const summary = await service.sweepPending("test");

    expect(summary.processed).toBe(2);
    expect(summary.sent).toBe(2);
    expect(summary.failed).toBe(0);
    expect(global.fetch).toHaveBeenCalledTimes(2);
  });

  it("isolates per-row failures: one failure does not stop the loop", async () => {
    const a = makeNotice();
    const b = makeNotice();
    mockCollection.findOneAndUpdate
      .mockResolvedValueOnce(a)
      .mockResolvedValueOnce(b)
      .mockResolvedValue(null);

    (global.fetch as jest.Mock)
      .mockRejectedValueOnce(new Error("timeout"))
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ sent: 1, failed: 0, cleanedUp: 0 }),
      });

    const summary = await service.sweepPending("test");

    expect(summary.processed).toBe(2);
    expect(summary.sent).toBe(1);
    expect(summary.failed).toBe(1);
  });

  it("submits the configured filter to findOneAndUpdate (gate fields), with no condition on the crawler's other stages", async () => {
    mockCollection.findOneAndUpdate.mockResolvedValue(null);
    await service.sweepPending("test");

    const [filter, update] = mockCollection.findOneAndUpdate.mock.calls[0];

    expect(filter.pushedAt).toBeNull();
    expect(filter.factsAt).toBeUndefined();
    expect(filter.aiSummaryAt).toBeUndefined();
    expect(filter.crawledAt).toBeUndefined();
    expect(filter.date).toEqual({ $gte: expect.any(String) });
    expect(filter.date.$gte).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(filter.pushAttempts).toEqual({
      $not: { $gte: config.notices.dispatch.maxAttempts },
    });
    expect(filter.isDeleted).toEqual({ $ne: true });
    expect(filter.$or).toEqual(
      expect.arrayContaining([
        { dispatchClaimedAt: null },
        { dispatchClaimedAt: { $exists: false } },
        expect.objectContaining({ dispatchClaimedAt: { $lt: expect.any(Date) } }),
      ]),
    );
    expect(update.$set.dispatchClaimedAt).toBeInstanceOf(Date);
  });

  it("computes the date floor in Asia/Seoul, not UTC, because the notice date is a KST day", async () => {
    jest.setSystemTime(new Date("2026-05-24T20:00:00Z"));
    mockCollection.findOneAndUpdate.mockResolvedValue(null);
    await service.sweepPending("tz-check");
    const [filter] = mockCollection.findOneAndUpdate.mock.calls[0];

    const { maxAgeDays } = config.notices.dispatch;

    expect(filter.date.$gte).toBe(
      moment("2026-05-25", "YYYY-MM-DD").subtract(maxAgeDays, "days").format("YYYY-MM-DD"),
    );
    expect(filter.date.$gte).not.toBe(
      moment("2026-05-24", "YYYY-MM-DD").subtract(maxAgeDays, "days").format("YYYY-MM-DD"),
    );
  });

  it("gate is immune to summarization lag — no crawl timestamp in the filter", async () => {
    mockCollection.findOneAndUpdate.mockResolvedValue(null);
    await service.sweepPending("lag-check");

    const [filter] = mockCollection.findOneAndUpdate.mock.calls[0];

    expect(Object.keys(filter)).not.toContain("crawledAt");
    expect(JSON.stringify(filter)).not.toContain("crawledAt");
  });

  it("propagates a changed maxAgeDays into the date floor", async () => {
    mockCollection.findOneAndUpdate.mockResolvedValue(null);
    await service.sweepPending("window-check", { maxAgeDays: 3 });

    const [filter] = mockCollection.findOneAndUpdate.mock.calls[0];

    expect(filter.date.$gte).toBe(
      moment(FIXED_NOW).tz("Asia/Seoul").subtract(3, "days").format("YYYY-MM-DD"),
    );
  });

  it("respects sweepBatchCap as the per-tick blast-radius cap", async () => {
    withSuccessfulFetch();
    mockCollection.findOneAndUpdate.mockImplementation(async () => makeNotice());

    const summary = await service.sweepPending("test", { sweepBatchCap: 2 });

    expect(summary.processed).toBe(2);
    expect(global.fetch).toHaveBeenCalledTimes(2);
  });

  it("returns status='in-progress' when a concurrent sweep is still running", async () => {
    let resolveClaim: (v: unknown) => void = () => undefined;
    const deferred = new Promise((r) => {
      resolveClaim = r;
    });
    mockCollection.findOneAndUpdate.mockReturnValueOnce(deferred);

    const firstPromise = service.sweepPending("first");
    await Promise.resolve();

    const secondSummary = await service.sweepPending("second");

    expect(secondSummary).toEqual({
      status: "in-progress",
      source: "second",
      processed: 0,
      sent: 0,
      failed: 0,
      skippedNoTopics: 0,
      cfCalls: 0,
      dedupedDocs: 0,
    });
    expect(global.fetch).not.toHaveBeenCalled();

    resolveClaim(null);
    const firstSummary = await firstPromise;
    expect(firstSummary.status).toBe("ok");

    mockCollection.findOneAndUpdate.mockResolvedValueOnce(null);
    const thirdSummary = await service.sweepPending("third");
    expect(thirdSummary.status).toBe("ok");
  });

  it("uses FIXED_NOW - claimLeaseMs as the lease expiry cutoff in $or", async () => {
    mockCollection.findOneAndUpdate.mockResolvedValue(null);
    await service.sweepPending("lease-check");
    const [filter] = mockCollection.findOneAndUpdate.mock.calls[0];

    const leaseClause = filter.$or.find(
      (c: { dispatchClaimedAt?: { $lt?: unknown } }) =>
        c.dispatchClaimedAt && c.dispatchClaimedAt.$lt instanceof Date,
    );

    expect(leaseClause).toBeDefined();
    const { claimLeaseMs, maxAgeDays } = config.notices.dispatch;
    expect(leaseClause.dispatchClaimedAt.$lt.getTime()).toBe(
      FIXED_NOW.getTime() - claimLeaseMs,
    );
    expect(filter.date.$gte).toBe(
      moment(FIXED_NOW).tz("Asia/Seoul").subtract(maxAgeDays, "days").format("YYYY-MM-DD"),
    );
  });

  it("propagates a changed maxAttempts into the filter ($not.$gte)", async () => {
    mockCollection.findOneAndUpdate.mockResolvedValue(null);
    await service.sweepPending("cap-check", { maxAttempts: 2 });

    const [filter] = mockCollection.findOneAndUpdate.mock.calls[0];

    expect(filter.pushAttempts).toEqual({ $not: { $gte: 2 } });
  });

  it("sweeps in the poller, which holds no internal token", async () => {
    mockCollection.findOneAndUpdate.mockResolvedValueOnce(null);
    const previous = process.env.ROLE;
    process.env.ROLE = "poller";

    try {
      const summary = await service.sweepPending("safety-net");

      expect(summary).toMatchObject({ status: "ok", processed: 0 });
    } finally {
      if (previous === undefined) delete process.env.ROLE;
      else process.env.ROLE = previous;
    }
  });

  it("treats an empty claim result as a queue drained and stops looping", async () => {
    mockCollection.findOneAndUpdate.mockResolvedValueOnce(null);

    const summary = await service.sweepPending("empty");

    expect(summary).toMatchObject({
      processed: 0,
      sent: 0,
      failed: 0,
      skippedNoTopics: 0,
    });
    expect(global.fetch).not.toHaveBeenCalled();
    expect(mockCollection.findOneAndUpdate).toHaveBeenCalledTimes(1);
  });
});

describe("NoticesDispatchService.sweepPending — cross-post grouping", () => {
  const HASH = "c".repeat(64);

  function withSuccessfulFetch() {
    (global.fetch as jest.Mock).mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ sent: 1, failed: 0, cleanedUp: 0 }),
    });
  }

  function claimQueue(docs: NoticeDoc[]) {
    let i = 0;
    mockCollection.findOneAndUpdate.mockImplementation(async () =>
      i < docs.length ? docs[i++] : null,
    );
  }

  const EARLIEST_COPY = new ObjectId();

  function sibling(sourceId: string, extra: Partial<NoticeDoc> = {}) {
    const notice = makeNotice({
      sourceId,
      title: "[교직] 성인지교육 이수 안내",
      contentHash: HASH,
      ...extra,
    } as Partial<NoticeDoc>);
    return { ...notice, dupOf: notice.contentHash ? EARLIEST_COPY : notice._id };
  }

  it("sends ONE push for a 3-way cross-post and resolves every member", async () => {
    withSuccessfulFetch();
    const docs = [
      sibling("skku-notice02"),
      sibling("skku-notice06"),
      sibling("skku-notice07"),
    ];
    claimQueue(docs);

    const summary = await service.sweepPending("test");

    expect(global.fetch).toHaveBeenCalledTimes(1);
    const payload = JSON.parse(
      (global.fetch as jest.Mock).mock.calls[0][1].body,
    );
    expect(payload.topics.sort()).toEqual([
      "category:academic",
      "category:event",
      "category:scholarship",
    ]);

    expect(summary.processed).toBe(3);
    expect(summary.sent).toBe(3);
    expect(summary.cfCalls).toBe(1);
    expect(summary.dedupedDocs).toBe(2);
    for (const doc of docs) {
      expect(mockCollection.updateOne).toHaveBeenCalledWith(
        { _id: doc._id },
        expect.objectContaining({
          $set: expect.objectContaining({ pushedAt: expect.any(Date) }),
        }),
      );
    }
  });

  it("folds a topic-less mirror (skku-main) into its siblings' group", async () => {
    withSuccessfulFetch();
    const main = sibling("skku-main");
    const docs = [main, sibling("skku-notice02")];
    claimQueue(docs);

    const summary = await service.sweepPending("test");

    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(summary.sent).toBe(2);
    expect(summary.skippedNoTopics).toBe(0);
    expect(mockCollection.updateOne).toHaveBeenCalledWith(
      { _id: main._id },
      expect.objectContaining({
        $set: expect.objectContaining({ pushedAt: expect.any(Date) }),
      }),
    );
    const payload = JSON.parse(
      (global.fetch as jest.Mock).mock.calls[0][1].body,
    );
    expect(payload.sourceId).toBe("skku-notice02");
  });

  it("sends all 16 topics for the 16-way department cross-post (MAX_TOPICS_PER_PUSH regression guard)", async () => {
    withSuccessfulFetch();
    const deptSources = [
      "art-undergrad",
      "art-grad",
      "sscience-undergrad",
      "sscience-grad",
      "scos-undergrad",
      "scos-grad",
      "liberalarts-undergrad",
      "liberalarts-grad",
      "coe-undergrad",
      "coe-grad",
      "ecostat-undergrad",
      "ecostat-grad",
      "sport-undergrad",
      "sport-grad",
      "cscience-undergrad",
      "cscience-grad",
    ];
    claimQueue(deptSources.map((s) => sibling(s)));

    const summary = await service.sweepPending("test");

    expect(global.fetch).toHaveBeenCalledTimes(1);
    const payload = JSON.parse(
      (global.fetch as jest.Mock).mock.calls[0][1].body,
    );
    expect(payload.topics).toHaveLength(16);
    expect(payload.topics.sort()).toEqual(
      deptSources.map((s) => `dept:${s}`).sort(),
    );
    expect(summary.sent).toBe(16);
    expect(summary.cfCalls).toBe(1);
    expect(summary.dedupedDocs).toBe(15);
  });

  it("cuts a cluster's topics to the 30 the function accepts, still in one push", async () => {
    withSuccessfulFetch();
    const boards = noticesConfig.categories.flatMap((category) => (category.tabMode === "picker" ? category.sourceIds : [])).slice(0, 31);
    claimQueue(boards.map((board) => sibling(board)));

    const summary = await service.sweepPending("test");

    expect(boards).toHaveLength(31);
    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(JSON.parse((global.fetch as jest.Mock).mock.calls[0][1].body).topics).toHaveLength(30);
    expect(summary.sent).toBe(31);
  });

  it("does NOT merge same-titled docs when contentHash is missing", async () => {
    withSuccessfulFetch();
    claimQueue([
      sibling("skku-notice02", { contentHash: null }),
      sibling("skku-notice06", { contentHash: null }),
    ]);

    const summary = await service.sweepPending("test");

    expect(global.fetch).toHaveBeenCalledTimes(2);
    expect(summary.sent).toBe(2);
    expect(summary.cfCalls).toBe(2);
    expect(summary.dedupedDocs).toBe(0);
  });

  it("skips a group whose members contribute no topics at all", async () => {
    claimQueue([sibling("does-not-exist-a"), sibling("does-not-exist-b")]);

    const summary = await service.sweepPending("test");

    expect(global.fetch).not.toHaveBeenCalled();
    expect(summary.skippedNoTopics).toBe(2);
    expect(summary.cfCalls).toBe(0);
  });

  it("releases the lease for EVERY member when the group's CF call fails", async () => {
    (global.fetch as jest.Mock).mockRejectedValue(new Error("ECONNRESET"));
    const docs = [sibling("skku-notice02"), sibling("skku-notice06")];
    claimQueue(docs);

    const summary = await service.sweepPending("test");

    expect(summary.failed).toBe(2);
    expect(summary.sent).toBe(0);
    expect(summary.cfCalls).toBe(1);
    for (const doc of docs) {
      const call = mockCollection.updateOne.mock.calls.find(
        (c: unknown[]) => (c[0] as { _id: unknown })._id === doc._id,
      );
      expect(call![1].$set).toHaveProperty("dispatchClaimedAt", null);
      expect(call![1].$set.pushError).toMatch(/ECONNRESET/);
      expect(call![1].$set).not.toHaveProperty("pushedAt");
    }
  });

  it("keeps sweepBatchCap a DOCUMENT cap, not a group cap", async () => {
    withSuccessfulFetch();
    claimQueue([
      sibling("skku-notice02"),
      sibling("skku-notice06"),
      sibling("skku-notice07"),
      sibling("skku-notice04"),
    ]);

    const summary = await service.sweepPending("test", { sweepBatchCap: 2 });

    expect(summary.processed).toBe(2);
    expect(mockCollection.findOneAndUpdate).toHaveBeenCalledTimes(2);
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });
});

describe("NoticesDispatchService.dispatchGroup — updateOne failure path", () => {
  it("rejects when the single updateOne on the skippedNoTopics path fails", async () => {
    mockCollection.updateOne.mockRejectedValueOnce(new Error("write conflict"));

    const notice = makeNotice({ sourceId: "does-not-exist" });

    await expect(service.dispatchGroup([notice])).rejects.toThrow("write conflict");
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it("returns result='failed' (does NOT reject) when only the success-path updateOne fails — catch fallback recovers", async () => {
    (global.fetch as jest.Mock).mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ sent: 1, failed: 0, cleanedUp: 0 }),
    });
    mockCollection.updateOne.mockRejectedValueOnce(new Error("disk full"));

    const out = await service.dispatchGroup([makeNotice()]);

    expect(out.result).toBe("failed");
    expect((out.error as Error).message).toBe("disk full");
    expect(mockCollection.updateOne).toHaveBeenCalledTimes(2);
  });

  it("rejects when BOTH updateOnes fail on the success path", async () => {
    (global.fetch as jest.Mock).mockResolvedValueOnce({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ sent: 1, failed: 0, cleanedUp: 0 }),
    });

    mockCollection.updateOne
      .mockRejectedValueOnce(new Error("first fail"))
      .mockRejectedValueOnce(new Error("lease release fail"));

    await expect(service.dispatchGroup([makeNotice()])).rejects.toThrow(
      "lease release fail",
    );
  });

  it("rejects when the lease-release updateOne fails on a 5xx", async () => {
    (global.fetch as jest.Mock).mockResolvedValueOnce({
      ok: false,
      status: 502,
      text: async () => "bad gateway",
    });

    mockCollection.updateOne.mockRejectedValueOnce(new Error("net partition"));

    await expect(service.dispatchGroup([makeNotice()])).rejects.toThrow(
      "net partition",
    );
  });

  it("rejects when the lease-release updateOne fails on a network error", async () => {
    (global.fetch as jest.Mock).mockRejectedValueOnce(new Error("ECONNRESET"));

    mockCollection.updateOne.mockRejectedValueOnce(new Error("mongo down"));

    await expect(service.dispatchGroup([makeNotice()])).rejects.toThrow("mongo down");
  });

  it("sweepPending propagates the rejection but releases sweepInFlight via finally — next sweep proceeds", async () => {
    mockCollection.findOneAndUpdate.mockResolvedValueOnce(
      makeNotice({ sourceId: "does-not-exist" }),
    );

    mockCollection.updateOne.mockRejectedValueOnce(new Error("write fail"));

    await expect(service.sweepPending("propagate")).rejects.toThrow("write fail");

    mockCollection.findOneAndUpdate.mockResolvedValueOnce(null);
    const followUp = await service.sweepPending("recovery");
    expect(followUp.status).toBe("ok");
  });
});

describe("NoticesDispatchService.sweepPending over the claim-aware fake", () => {
  const id = (n: number) => new ObjectId(n.toString(16).padStart(24, "0"));
  const notice = (n: number, date: string) => makeNotice({ _id: id(n), date, title: `notice ${n}`, contentHash: `hash-${n}` });

  it("claims a backlog over sweepBatchCap newest first: by date, then by _id within a day (umbrella issue 76)", async () => {
    const repository = new FakeNoticesDispatchRepository();
    const pushClient = new FakeNoticesDispatchClient();
    repository.notices = [notice(1, "2026-05-20"), notice(2, "2026-05-24"), notice(3, "2026-05-22"), notice(4, "2026-05-24")];
    const sweeper = new NoticesDispatchService(asReal<NoticesDispatchRepository>(repository), asReal<NoticesDispatchClient>(pushClient), clock);

    const summary = await sweeper.sweepPending("test", { sweepBatchCap: 3 });

    expect(summary.processed).toBe(3);
    expect(pushClient.pushes.map((push) => push.notice._id)).toEqual([id(4), id(2), id(3)]);
    expect(repository.notices.find((stored) => stored._id.equals(id(1)))?.pushedAt).toBeNull();
  });
});

describe("NoticesDispatchService.sweepPending over copies the crawler linked", () => {
  const id = (n: number) => new ObjectId(n.toString(16).padStart(24, "0"));
  const linked = (n: number, sourceId: string, title: string, contentHash: string | null, dupOf: ObjectId | undefined) =>
    makeNotice({ _id: id(n), sourceId, articleNo: 500 + n, date: "2026-05-24", title, contentHash, ...(dupOf ? { dupOf } : {}) });

  it("sends one push per article: the copies across boards and a padded title merge, the rest push alone", async () => {
    const repository = new FakeNoticesDispatchRepository();
    const pushClient = new FakeNoticesDispatchClient();
    repository.notices = [
      linked(1, "skku-main", "수강신청 안내", "hash-a", id(1)),
      linked(2, "skku-notice02", "수강신청 안내", "hash-a", id(1)),
      linked(3, "skku-notice06", "  수강신청 안내 ", "hash-a", id(1)),
      linked(4, "skku-notice07", "수강신청 안내", null, id(4)),
      linked(5, "skku-notice03", "새 공지", "hash-c", undefined),
      linked(6, "skku-notice04", "채용 안내", "hash-d", id(6)),
      linked(7, "skku-notice05", "모집 안내", "hash-e", id(7)),
    ];
    const sweeper = new NoticesDispatchService(asReal<NoticesDispatchRepository>(repository), asReal<NoticesDispatchClient>(pushClient), clock);

    const summary = await sweeper.sweepPending("test");

    expect(summary).toMatchObject({ processed: 7, sent: 7, failed: 0, cfCalls: 5, dedupedDocs: 2 });
    const pushes = pushClient.pushes.map((push) => ({ id: push.notice._id.toHexString(), topics: [...push.topics].sort() }));
    expect(pushes.sort((a, b) => a.id.localeCompare(b.id))).toEqual([
      { id: id(2).toHexString(), topics: ["category:academic", "category:scholarship"] },
      { id: id(4).toHexString(), topics: ["category:event"] },
      { id: id(5).toHexString(), topics: ["general:skku-notice03"] },
      { id: id(6).toHexString(), topics: ["category:career"] },
      { id: id(7).toHexString(), topics: ["category:recruitment"] },
    ]);
    expect(repository.notices.every((stored) => stored.pushedAt instanceof Date)).toBe(true);
  });
});

describe("NoticesDispatchService.sweepPending over a cluster that pushed in an earlier sweep", () => {
  const DAY = 24 * 60 * 60 * 1000;
  const id = (n: number) => new ObjectId(n.toString(16).padStart(24, "0"));
  const ago = (ms: number) => new Date(FIXED_NOW.getTime() - ms);
  const anchor = id(1);
  const copy = (n: number, sourceId: string, extra: Partial<NoticeDoc> = {}) =>
    makeNotice({ _id: id(n), sourceId, articleNo: 700 + n, date: "2026-05-24", title: "수강신청 안내", contentHash: "hash-a", dupOf: anchor, ...extra });
  const earlier = (sourceId: string, pushedAgo: number, extra: Partial<NoticeDoc> = {}) =>
    copy(1, sourceId, { pushedAt: ago(pushedAgo), pushAttempts: 1, ...extra });

  let repository: FakeNoticesDispatchRepository;
  let pushClient: FakeNoticesDispatchClient;
  let sweeper: NoticesDispatchService;

  beforeEach(() => {
    repository = new FakeNoticesDispatchRepository();
    pushClient = new FakeNoticesDispatchClient();
    sweeper = new NoticesDispatchService(asReal<NoticesDispatchRepository>(repository), asReal<NoticesDispatchClient>(pushClient), clock);
  });

  it("pushes a copy on a new board to that board's topics only, and excludes the topics the cluster already reached", async () => {
    repository.notices = [earlier("skku-notice02", 3 * DAY), copy(2, "skku-notice06")];

    const summary = await sweeper.sweepPending("test");

    expect(summary).toMatchObject({ processed: 1, sent: 1, failed: 0, skippedNoTopics: 0, cfCalls: 1 });
    expect(pushClient.pushes.map(({ topics, excludeTopics }) => ({ topics, excludeTopics }))).toEqual([
      { topics: ["category:scholarship"], excludeTopics: ["category:academic"] },
    ]);
    expect(repository.notices.find((stored) => stored._id.equals(id(2)))).toMatchObject({ pushedAt: FIXED_NOW, pushAttempts: 1 });
  });

  it("skips a copy whose boards the cluster already reached as a duplicate: no push, no attempt, the lease released", async () => {
    repository.notices = [earlier("skku-notice02", 3 * DAY), copy(2, "skku-notice02")];

    const summary = await sweeper.sweepPending("test");

    expect(summary).toMatchObject({ processed: 1, sent: 0, failed: 0, skippedNoTopics: 0, cfCalls: 0 });
    expect(pushClient.pushes).toEqual([]);
    expect(repository.notices.find((stored) => stored._id.equals(id(2)))).toMatchObject({
      pushedAt: FIXED_NOW,
      pushSkippedReason: "duplicate",
      dispatchClaimedAt: null,
      pushError: null,
    });
    expect(repository.notices.find((stored) => stored._id.equals(id(2)))?.pushAttempts).toBe(0);
  });

  it.each([
    ["one millisecond inside the window", 7 * DAY - 1, "duplicate"],
    ["exactly 7 days ago", 7 * DAY, "full"],
    ["one millisecond past 7 days", 7 * DAY + 1, "full"],
  ])("treats an earlier push %s as %s", async (_case, pushedAgo, expected) => {
    repository.notices = [earlier("skku-notice02", pushedAgo), copy(2, "skku-notice02")];

    await sweeper.sweepPending("test");

    expect(pushClient.pushes.map(({ topics, excludeTopics }) => ({ topics, excludeTopics }))).toEqual(
      expected === "full" ? [{ topics: ["category:academic"], excludeTopics: [] }] : [],
    );
  });

  it("covers every board the cluster ever pushed while its latest push is inside the window: an older push on the claimed board still counts", async () => {
    repository.notices = [earlier("skku-notice02", 8 * DAY), copy(3, "skku-notice06", { pushedAt: ago(3 * DAY), pushAttempts: 1 }), copy(2, "skku-notice02")];

    const summary = await sweeper.sweepPending("test");

    expect(pushClient.pushes).toEqual([]);
    expect(summary).toMatchObject({ processed: 1, sent: 0, cfCalls: 0 });
    expect(repository.notices.find((stored) => stored._id.equals(id(2)))).toMatchObject({ pushSkippedReason: "duplicate" });
  });

  it("pushes in full when the cluster's only push is 8 days old", async () => {
    repository.notices = [earlier("skku-notice02", 8 * DAY), copy(2, "skku-notice02")];

    await sweeper.sweepPending("test");

    expect(pushClient.pushes.map(({ topics, excludeTopics }) => ({ topics, excludeTopics }))).toEqual([{ topics: ["category:academic"], excludeTopics: [] }]);
  });

  it("counts the backlog stamp, an epoch pushedAt, as covering nothing", async () => {
    repository.notices = [earlier("skku-notice02", FIXED_NOW.getTime()), copy(2, "skku-notice02")];

    await sweeper.sweepPending("test");

    expect(pushClient.pushes.map(({ topics, excludeTopics }) => ({ topics, excludeTopics }))).toEqual([{ topics: ["category:academic"], excludeTopics: [] }]);
  });

  it("counts a skipped copy as no push: it covers no board and does not move the window", async () => {
    repository.notices = [
      earlier("skku-notice02", 8 * DAY),
      copy(3, "skku-notice02", { pushedAt: ago(DAY), pushSkippedReason: "duplicate" }),
      copy(4, "skku-main", { pushedAt: ago(DAY), pushSkippedReason: "no-topic" }),
      copy(2, "skku-notice02"),
    ];

    await sweeper.sweepPending("test");

    expect(pushClient.pushes.map(({ topics, excludeTopics }) => ({ topics, excludeTopics }))).toEqual([{ topics: ["category:academic"], excludeTopics: [] }]);
  });

  it("does not count another cluster's push, nor an unlinked notice's", async () => {
    repository.notices = [
      makeNotice({ _id: id(5), sourceId: "skku-notice02", date: "2026-05-24", pushedAt: ago(DAY), dupOf: id(5) }),
      makeNotice({ _id: id(6), sourceId: "skku-notice02", date: "2026-05-24", pushedAt: ago(DAY) }),
      copy(2, "skku-notice02"),
    ];

    await sweeper.sweepPending("test");

    expect(pushClient.pushes.map(({ topics, excludeTopics }) => ({ topics, excludeTopics }))).toEqual([{ topics: ["category:academic"], excludeTopics: [] }]);
  });

  it("merges the copies claimed in one sweep into one push, minus the topics an earlier sweep's copy reached", async () => {
    repository.notices = [earlier("skku-notice02", 2 * DAY), copy(2, "skku-notice06"), copy(3, "skku-notice07"), copy(4, "skku-notice02")];

    const summary = await sweeper.sweepPending("test");

    expect(summary).toMatchObject({ processed: 3, sent: 3, cfCalls: 1 });
    expect(pushClient.pushes).toHaveLength(1);
    expect(pushClient.pushes[0]).toMatchObject({ excludeTopics: ["category:academic"] });
    expect([...(pushClient.pushes[0]?.topics ?? [])].sort()).toEqual(["category:event", "category:scholarship"]);
  });

  it("reads the earlier copies once per sweep, and not at all when nothing is claimed", async () => {
    const reads = jest.spyOn(repository, "listPushedCopies");
    repository.notices = [earlier("skku-notice02", 2 * DAY), copy(2, "skku-notice06"), copy(3, "skku-notice07")];

    await sweeper.sweepPending("test");
    await sweeper.sweepPending("test");

    expect(reads).toHaveBeenCalledTimes(1);
    expect(reads.mock.calls[0]?.[0]).toEqual([anchor]);
    expect(reads.mock.calls[0]?.[1]).toEqual(expect.arrayContaining([id(2), id(3)]));
  });

  it("pushes nothing and rejects when the read of the earlier copies fails, leaving the claims to expire", async () => {
    jest.spyOn(repository, "listPushedCopies").mockRejectedValueOnce(new Error("mongo down"));
    repository.notices = [copy(2, "skku-notice06")];

    await expect(sweeper.sweepPending("test")).rejects.toThrow("mongo down");
    expect(pushClient.pushes).toEqual([]);
    expect(repository.notices[0]?.pushedAt).toBeNull();
  });

  it("logs the topics sent, the topics excluded and the function's excluded count with the push", async () => {
    const info = jest.spyOn(logger, "info").mockImplementation(() => undefined);
    pushClient.response = { sent: 4, failed: 0, cleanedUp: 0, excluded: 9 };
    repository.notices = [earlier("skku-notice02", 3 * DAY), copy(2, "skku-notice06")];

    try {
      await sweeper.sweepPending("test");

      const sent = info.mock.calls.map(([fields]) => fields as Record<string, unknown>).find((fields) => fields.event === "notices.dispatch.sent");
      expect(sent).toMatchObject({ sentTopics: ["category:scholarship"], excludeTopics: ["category:academic"], excluded: 9, sent: 4 });
    } finally {
      info.mockRestore();
    }
  });

  it("warns when a send with excluded topics is answered with no excluded count, and not when it is answered or excludes nothing", async () => {
    const warn = jest.spyOn(logger, "warn").mockImplementation(() => undefined);
    const unconfirmed = () => warn.mock.calls.filter(([fields]) => (fields as { event?: string }).event === "notices.dispatch.exclusion_unconfirmed");

    try {
      repository.notices = [earlier("skku-notice02", 3 * DAY), copy(2, "skku-notice06")];
      await sweeper.sweepPending("test");
      const withoutCount = unconfirmed().length;
      pushClient.response = { sent: 1, failed: 0, cleanedUp: 0, excluded: 0 };
      repository.notices = [earlier("skku-notice02", 3 * DAY), copy(3, "skku-notice06")];
      await sweeper.sweepPending("test");
      pushClient.response = { sent: 1, failed: 0, cleanedUp: 0 };
      repository.notices = [copy(4, "skku-notice07", { dupOf: id(4) })];
      await sweeper.sweepPending("test");

      expect(withoutCount).toBe(1);
      expect(unconfirmed()).toHaveLength(1);
    } finally {
      warn.mockRestore();
    }
  });
});

describe("NoticesDispatchService.sweepPending with push delivery suppressed", () => {
  it("marks the claimed notice pushed, so a later sweep never sends it, and does not call its exclusions unconfirmed", async () => {
    const warn = jest.spyOn(logger, "warn").mockImplementation(() => undefined);
    const repository = new FakeNoticesDispatchRepository();
    const pushClient = new FakeNoticesDispatchClient();
    const sweeper = new NoticesDispatchService(asReal<NoticesDispatchRepository>(repository), asReal<NoticesDispatchClient>(pushClient), clock);
    const anchor = new ObjectId();
    const copyOf = (sourceId: string, extra: Partial<NoticeDoc> = {}) => makeNotice({ sourceId, date: "2026-05-24", contentHash: "hash-a", dupOf: anchor, ...extra });
    const earlier = copyOf("skku-notice02", { _id: anchor, pushedAt: new Date(FIXED_NOW.getTime() - 60_000), pushAttempts: 1 });
    const claimed = copyOf("skku-notice06");
    repository.notices = [earlier, claimed];
    pushClient.response = { sent: 0, failed: 0, cleanedUp: 0, suppressed: true };

    try {
      const first = await sweeper.sweepPending("test");
      const second = await sweeper.sweepPending("test");

      expect([first, second]).toMatchObject([{ processed: 1, sent: 1, failed: 0 }, { processed: 0 }]);
      expect(pushClient.pushes).toHaveLength(1);
      expect(pushClient.pushes[0]?.excludeTopics).toEqual(["category:academic"]);
      expect(repository.notices.find((stored) => stored._id.equals(claimed._id))).toMatchObject({ pushedAt: FIXED_NOW, dispatchClaimedAt: null });
      expect(warn).not.toHaveBeenCalled();
    } finally {
      warn.mockRestore();
    }
  });
});
