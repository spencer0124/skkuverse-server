jest.mock("../infra/logger", () => ({
  info: jest.fn(),
  warn: jest.fn(),
  error: jest.fn(),
  debug: jest.fn(),
}));
jest.mock("@sentry/nestjs", () => ({
  captureException: jest.fn(),
  captureCheckIn: jest.fn(),
}));

import { inspect } from "node:util";
import { PollerRegistryService } from "./poller-registry.service";

const logger = require("../infra/logger");
const Sentry = require("@sentry/nestjs");

async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) await Promise.resolve();
}

const events = (mock: jest.Mock): string[] =>
  mock.mock.calls.map(([fields]) => (fields as { event: string }).event);

function declaredFailing(): string[] {
  const transitions = [logger.error, logger.info]
    .flatMap((mock: jest.Mock) =>
      mock.mock.calls.map(([fields], i) => ({
        order: mock.mock.invocationCallOrder[i]!,
        ...(fields as { event: string; name: string }),
      })),
    )
    .sort((a, b) => a.order - b.order);
  const declared = new Set<string>();
  for (const { event, name } of transitions) {
    if (event === "poller.failing") declared.add(name);
    if (event === "poller.recovered") declared.delete(name);
  }
  return [...declared];
}

describe("PollerRegistryService", () => {
  let registry: PollerRegistryService;
  let savedRole: string | undefined;

  beforeEach(() => {
    jest.useFakeTimers();
    savedRole = process.env.ROLE;
    process.env.ROLE = "combined";
    registry = new PollerRegistryService();
  });

  afterEach(() => {
    registry.onApplicationShutdown();
    if (savedRole === undefined) delete process.env.ROLE;
    else process.env.ROLE = savedRole;
    jest.useRealTimers();
    jest.clearAllMocks();
  });

  describe("onApplicationBootstrap", () => {
    it("no-op when nothing is registered", () => {
      registry.onApplicationBootstrap();

      expect(registry.isReady()).toBe(false);
    });

    it("runs each fn once immediately as warm-up", () => {
      const fn1 = jest.fn();
      const fn2 = jest.fn();
      registry.registerPoller(fn1, 1000, "a");
      registry.registerPoller(fn2, 2000, "b");

      registry.onApplicationBootstrap();

      expect(fn1).toHaveBeenCalledTimes(1);
      expect(fn2).toHaveBeenCalledTimes(1);
    });

    it("registers a setInterval per poller and ticks at the configured interval", async () => {
      const fn1 = jest.fn();
      const fn2 = jest.fn();
      registry.registerPoller(fn1, 1000, "a");
      registry.registerPoller(fn2, 2500, "b");

      registry.onApplicationBootstrap();
      await Promise.resolve();
      await Promise.resolve();
      jest.advanceTimersByTime(1000);
      await Promise.resolve();
      await Promise.resolve();

      expect(fn1).toHaveBeenCalledTimes(2);
      expect(fn2).toHaveBeenCalledTimes(1);

      jest.advanceTimersByTime(1500);
      await Promise.resolve();
      await Promise.resolve();
      expect(fn1).toHaveBeenCalledTimes(3);
      expect(fn2).toHaveBeenCalledTimes(2);
    });
  });

  describe("in-flight guard", () => {
    it("skips ticks while a previous run is still pending and warns", async () => {
      let resolveFn: () => void;
      const pending = new Promise<void>((r) => {
        resolveFn = r;
      });
      const fn = jest.fn(() => pending);
      registry.registerPoller(fn, 1000, "slow");

      registry.onApplicationBootstrap();

      expect(fn).toHaveBeenCalledTimes(1);

      jest.advanceTimersByTime(3000);
      expect(fn).toHaveBeenCalledTimes(1);
      expect(logger.debug).toHaveBeenCalledWith(
        { event: "poller.skipped_in_flight", name: "slow" },
        "Poller skipped: previous run still in flight",
      );
      expect(logger.debug).toHaveBeenCalledTimes(3);
      expect(logger.warn).not.toHaveBeenCalled();

      resolveFn!();
      await Promise.resolve();
      await Promise.resolve();

      jest.advanceTimersByTime(1000);
      expect(fn).toHaveBeenCalledTimes(2);
    });

    it("resets inFlight after fn rejects and allows the next tick", async () => {
      let calls = 0;
      const fn = jest.fn(() => {
        calls += 1;
        return calls === 1 ? Promise.reject(new Error("boom")) : Promise.resolve();
      });
      registry.registerPoller(fn, 1000, "flaky");

      registry.onApplicationBootstrap();
      await settle();
      jest.advanceTimersByTime(1000);
      await settle();

      expect(fn).toHaveBeenCalledTimes(2);
    });
  });

  describe("failure state transitions", () => {
    it("declares a fast poller failing on its third failure in a row, once", async () => {
      const fn = jest.fn(() => Promise.reject(new Error("upstream down")));
      registry.registerPoller(fn, 1000, "fast");

      registry.onApplicationBootstrap();
      await settle();
      for (let i = 0; i < 4; i++) {
        jest.advanceTimersByTime(1000);
        await settle();
      }

      expect(events(logger.error)).toEqual(["poller.failing"]);
      expect(logger.error).toHaveBeenCalledWith(
        expect.objectContaining({ name: "fast", failures: 3 }),
        "Poller failing",
      );
      expect(Sentry.captureException).toHaveBeenCalledTimes(1);
      expect(Sentry.captureException).toHaveBeenCalledWith(expect.any(Error), {
        tags: { poller: "fast" },
      });
      expect(events(logger.debug).filter((e) => e === "poller.tick_failed")).toHaveLength(4);
      expect(declaredFailing()).toEqual(["fast"]);
    });

    it("lets a single failed tick pass without an error line", async () => {
      let calls = 0;
      const fn = jest.fn(() => (++calls === 1 ? Promise.reject(new Error("blip")) : undefined));
      registry.registerPoller(fn, 1000, "blippy");

      registry.onApplicationBootstrap();
      await settle();
      jest.advanceTimersByTime(1000);
      await settle();

      expect(logger.error).not.toHaveBeenCalled();
      expect(logger.info.mock.calls.map(([f]: [{ event: string }]) => f.event)).not.toContain(
        "poller.recovered",
      );
      expect(Sentry.captureException).not.toHaveBeenCalled();
    });

    it("declares a slow poller (15 minutes or more between ticks) on its first failure, and logs its recovery", async () => {
      let calls = 0;
      const fn = jest.fn(() => (++calls === 1 ? Promise.reject(new Error("sweep failed")) : undefined));
      registry.registerPoller(fn, 15 * 60_000, "slow");

      registry.onApplicationBootstrap();
      await settle();

      expect(events(logger.error)).toEqual(["poller.failing"]);

      jest.advanceTimersByTime(15 * 60_000);
      await settle();
      expect(logger.info).toHaveBeenCalledWith(
        expect.objectContaining({ event: "poller.recovered", name: "slow", failures: 1 }),
        "Poller recovered",
      );
      expect(declaredFailing()).toEqual([]);
    });

    it.each([
      ["at one minute", 60_000],
      ["at four minutes", 4 * 60_000],
      ["just under 15 minutes", 15 * 60_000 - 1],
    ])("lets a minute-scale poller's single failure pass %s", async (_label, intervalMs) => {
      let calls = 0;
      const fn = jest.fn(() => (++calls === 1 ? Promise.reject(new Error("ECONNRESET")) : undefined));
      registry.registerPoller(fn, intervalMs, "manifest");

      registry.onApplicationBootstrap();
      await settle();
      jest.advanceTimersByTime(intervalMs);
      await settle();

      expect(fn).toHaveBeenCalledTimes(2);
      expect(logger.error).not.toHaveBeenCalled();
      expect(Sentry.captureException).not.toHaveBeenCalled();
      expect(events(logger.info)).not.toContain("poller.recovered");
    });

    it.each([
      ["at one minute", 60_000],
      ["at four minutes", 4 * 60_000],
      ["just under 15 minutes", 15 * 60_000 - 1],
    ])("declares a minute-scale poller failing on its second failure in a row %s, once, and resets on recovery", async (_label, intervalMs) => {
      let failing = true;
      const fn = jest.fn(() => (failing ? Promise.reject(new Error("manifest 503")) : undefined));
      registry.registerPoller(fn, intervalMs, "manifest");

      registry.onApplicationBootstrap();
      await settle();

      expect(logger.error).not.toHaveBeenCalled();

      jest.advanceTimersByTime(intervalMs);
      await settle();
      expect(events(logger.error)).toEqual(["poller.failing"]);
      expect(logger.error).toHaveBeenCalledWith(
        expect.objectContaining({ name: "manifest", failures: 2 }),
        "Poller failing",
      );
      expect(Sentry.captureException).toHaveBeenCalledTimes(1);
      expect(Sentry.captureException).toHaveBeenCalledWith(expect.any(Error), {
        tags: { poller: "manifest" },
      });

      jest.advanceTimersByTime(intervalMs);
      await settle();
      expect(Sentry.captureException).toHaveBeenCalledTimes(1);

      failing = false;
      jest.advanceTimersByTime(intervalMs);
      await settle();
      expect(logger.info).toHaveBeenCalledWith(
        expect.objectContaining({ event: "poller.recovered", name: "manifest", failures: 3 }),
        "Poller recovered",
      );
      expect(declaredFailing()).toEqual([]);

      failing = true;
      jest.advanceTimersByTime(intervalMs);
      await settle();
      expect(Sentry.captureException).toHaveBeenCalledTimes(1);
      expect(declaredFailing()).toEqual([]);
    });

    it("counts a synchronous throw as a failure", async () => {
      registry.registerPoller(
        () => {
          throw new Error("sync");
        },
        15 * 60_000,
        "thrower",
      );

      registry.onApplicationBootstrap();
      await settle();

      expect(events(logger.error)).toEqual(["poller.failing"]);
    });

    it("reminds every 15 minutes while a poller stays down", async () => {
      registry.registerPoller(() => Promise.reject(new Error("down")), 60_000, "down");

      registry.onApplicationBootstrap();
      await settle();
      for (let i = 0; i < 16; i++) {
        jest.advanceTimersByTime(60_000);
        await settle();
      }

      expect(events(logger.warn)).toEqual(["poller.still_failing"]);
      expect(logger.error).toHaveBeenCalledTimes(1);
    });
  });

  describe("heartbeat ping", () => {
    const PING_URL = "https://hc-ping.com/0f0e0d0c-test-ping-uuid";
    const HEARTBEAT_MS = 5 * 60_000;
    const WEEK_MS = 7 * 24 * 60 * 60_000;
    const realFetch = global.fetch;
    const realSetImmediate = setImmediate;
    let fetchMock: jest.Mock;
    let savedUrl: string | undefined;

    async function tick(intervalMs: number, times: number): Promise<void> {
      for (let i = 0; i < times; i++) {
        jest.advanceTimersByTime(intervalMs);
        await settle();
      }
    }

    function withPingUrl(url: string | undefined): void {
      if (url === undefined) delete process.env.HEALTHCHECKS_POLLER_PING_URL;
      else process.env.HEALTHCHECKS_POLLER_PING_URL = url;
    }

    beforeEach(() => {
      savedUrl = process.env.HEALTHCHECKS_POLLER_PING_URL;
      withPingUrl(PING_URL);
      fetchMock = jest.fn().mockResolvedValue(new Response(null, { status: 200 }));
      global.fetch = fetchMock as unknown as typeof fetch;
    });

    afterEach(() => {
      global.fetch = realFetch;
      withPingUrl(savedUrl);
    });

    it("pings the check once every 5 minutes", async () => {
      registry.registerPoller(jest.fn(), 10_000, "p");

      registry.onApplicationBootstrap();
      await settle();
      await tick(HEARTBEAT_MS, 3);

      expect(fetchMock).toHaveBeenCalledTimes(3);
      expect(fetchMock.mock.calls.every(([url]) => url === PING_URL)).toBe(true);
    });

    it("sends no Sentry check-in, while the pollers are healthy or a fast one is failing", async () => {
      let failing = false;
      registry.registerPoller(
        () => (failing ? Promise.reject(new Error("upstream down")) : undefined),
        10_000,
        "fast",
      );

      registry.onApplicationBootstrap();
      await settle();
      await tick(10_000, 30);
      failing = true;
      await tick(10_000, 30);

      expect(declaredFailing()).toEqual(["fast"]);
      expect(Sentry.captureCheckIn).not.toHaveBeenCalled();
    });

    it("does not ping while a fast poller is declared failing, and pings again once it recovers", async () => {
      let failing = true;
      registry.registerPoller(
        () => (failing ? Promise.reject(new Error("upstream down")) : undefined),
        10_000,
        "fast",
      );

      registry.onApplicationBootstrap();
      await settle();
      await tick(10_000, 30);

      expect(declaredFailing()).toEqual(["fast"]);
      expect(fetchMock).not.toHaveBeenCalled();

      failing = false;
      await tick(10_000, 30);
      expect(fetchMock).toHaveBeenCalled();
    });

    it("does not ping at all when no ping URL is set", async () => {
      withPingUrl(undefined);
      registry.registerPoller(jest.fn(), 10_000, "p");

      registry.onApplicationBootstrap();
      await settle();
      await tick(HEARTBEAT_MS, 2);

      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("keeps pinging while only a slow poller is failing, which still reports through its own Issue", async () => {
      registry.registerPoller(() => Promise.reject(new Error("crawl failed")), WEEK_MS, "weekly");

      registry.onApplicationBootstrap();
      await settle();
      await tick(HEARTBEAT_MS, 2);

      expect(declaredFailing()).toEqual(["weekly"]);
      expect(Sentry.captureException).toHaveBeenCalledWith(expect.any(Error), {
        tags: { poller: "weekly" },
      });
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it("does not ping when a slow and a fast poller are both failing", async () => {
      registry.registerPoller(() => Promise.reject(new Error("crawl failed")), WEEK_MS, "weekly");
      registry.registerPoller(() => Promise.reject(new Error("upstream down")), 10_000, "fast");

      registry.onApplicationBootstrap();
      await settle();
      await tick(10_000, 30);

      expect(declaredFailing()).toEqual(["weekly", "fast"]);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("stops pinging after shutdown", () => {
      registry.registerPoller(jest.fn(), 60_000, "p");

      registry.onApplicationBootstrap();
      registry.onApplicationShutdown();
      jest.advanceTimersByTime(10 * HEARTBEAT_MS);

      expect(fetchMock).not.toHaveBeenCalled();
    });

    it("gives up on a ping that hangs within ten seconds", async () => {
      let signal: AbortSignal | undefined;
      fetchMock.mockImplementation((_url: string, init?: RequestInit) => {
        signal = init?.signal ?? undefined;
        return new Promise(() => {});
      });
      registry.registerPoller(jest.fn(), 60_000, "p");

      registry.onApplicationBootstrap();
      await settle();
      await tick(HEARTBEAT_MS, 1);
      await tick(10_000, 1);

      expect(signal?.aborted).toBe(true);
    });

    it.each([
      ["rejects", () => Promise.reject(new Error(`request to ${PING_URL} failed, reason: ECONNRESET`))],
      ["answers 500", () => Promise.resolve(new Response(null, { status: 500 }))],
    ])("keeps the pollers and the heartbeat going when the ping %s, and never logs the URL", async (_label, answer) => {
      const unhandled: unknown[] = [];
      const onUnhandled = (reason: unknown): void => {
        unhandled.push(reason);
      };
      process.on("unhandledRejection", onUnhandled);
      fetchMock.mockImplementation(answer);
      const fn = jest.fn();
      registry.registerPoller(fn, 60_000, "p");

      try {
        registry.onApplicationBootstrap();
        await settle();
        await tick(60_000, 10);
        await new Promise((resolve) => realSetImmediate(resolve));

        expect(unhandled).toEqual([]);
        expect(fetchMock).toHaveBeenCalledTimes(2);
        expect(fn).toHaveBeenCalledTimes(11);
        expect(events(logger.warn)).toContain("poller.healthchecks_ping_failed");
        const logged = [logger.info, logger.warn, logger.error, logger.debug]
          .map((m: jest.Mock) => inspect(m.mock.calls, { depth: 8 }))
          .join("\n");
        expect(logged).not.toContain("test-ping-uuid");
      } finally {
        process.off("unhandledRejection", onUnhandled);
      }
    });
  });

  describe("onApplicationShutdown", () => {
    it("clears all intervals so no further ticks fire", () => {
      const fn = jest.fn();
      registry.registerPoller(fn, 1000, "stop");

      registry.onApplicationBootstrap();

      expect(fn).toHaveBeenCalledTimes(1);

      registry.onApplicationShutdown();
      jest.advanceTimersByTime(5000);
      expect(fn).toHaveBeenCalledTimes(1);
    });

    it("is idempotent", () => {
      registry.registerPoller(jest.fn(), 1000, "idem");
      registry.onApplicationBootstrap();
      registry.onApplicationShutdown();

      expect(() => registry.onApplicationShutdown()).not.toThrow();
    });
  });

  describe("isReady", () => {
    it("is false before bootstrap, even when pollers are registered", () => {
      registry.registerPoller(jest.fn(), 1000, "r");

      expect(registry.isReady()).toBe(false);
    });

    it("is true after bootstrap when at least one poller is registered", () => {
      registry.registerPoller(jest.fn(), 1000, "r");

      registry.onApplicationBootstrap();

      expect(registry.isReady()).toBe(true);
    });

    it("is false after shutdown", () => {
      registry.registerPoller(jest.fn(), 1000, "r");

      registry.onApplicationBootstrap();
      registry.onApplicationShutdown();

      expect(registry.isReady()).toBe(false);
    });

    it("is true only when all registered pollers have a live interval", () => {
      registry.registerPoller(jest.fn(), 1000, "a");
      registry.registerPoller(jest.fn(), 1000, "b");
      registry.registerPoller(jest.fn(), 1000, "c");

      registry.onApplicationBootstrap();

      expect(registry.isReady()).toBe(true);
    });
  });

  describe("Nest lifecycle hooks", () => {
    it("onApplicationBootstrap starts pollers when ROLE !== 'api' (combined)", () => {
      const prev = process.env.ROLE;
      try {
        delete process.env.ROLE;
        registry.registerPoller(jest.fn(), 1000, "x");

        registry.onApplicationBootstrap();

        expect(registry.isReady()).toBe(true);
      } finally {
        if (prev === undefined) delete process.env.ROLE;
        else process.env.ROLE = prev;
      }
    });

    it("onApplicationBootstrap does NOT start pollers under ROLE=api", () => {
      const prev = process.env.ROLE;
      try {
        process.env.ROLE = "api";
        registry.registerPoller(jest.fn(), 1000, "x");

        registry.onApplicationBootstrap();

        expect(registry.isReady()).toBe(false);
      } finally {
        if (prev === undefined) delete process.env.ROLE;
        else process.env.ROLE = prev;
      }
    });

    it("onApplicationShutdown stops all pollers", () => {
      registry.registerPoller(jest.fn(), 1000, "x");
      registry.onApplicationBootstrap();
      expect(registry.isReady()).toBe(true);

      registry.onApplicationShutdown();

      expect(registry.isReady()).toBe(false);
    });
  });
});
