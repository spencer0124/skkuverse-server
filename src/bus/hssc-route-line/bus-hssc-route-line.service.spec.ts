/**
 * docs/decisions/0013-runtime-data-in-mongodb.md
 * docs/decisions/0018-hssc-arrival-estimates.md
 */
jest.mock("../../infra/logger", () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }));
import { hsscRouteLineFixture } from "../../../__tests__/helpers/bus/hssc-route-line";
import { FakeBusHsscRouteLineRepository } from "../../../__tests__/helpers/fakes/bus/bus-hssc-route-line.repository.fake";
import { asReal } from "../../../__tests__/helpers/fakes/public-of";
import type { Clock } from "../../infra/clock";
import logger from "../../infra/logger";
import { DATASET_CACHE_TTL_MS, DATASET_STALE_WINDOW_MS } from "../../shared/dataset.constants";
import type { BusHsscRouteLineRepository } from "./bus-hssc-route-line.repository";
import { BusHsscRouteLineService } from "./bus-hssc-route-line.service";

const NOW = new Date("2026-10-23T04:00:00.000Z");
const mockedLogger = logger as unknown as Record<"error", jest.Mock>;

function setup() {
  let now = NOW;
  const clock: Clock = { now: () => now };
  const repository = new FakeBusHsscRouteLineRepository();
  const routeLine = new BusHsscRouteLineService(asReal<BusHsscRouteLineRepository>(repository), clock);
  const advanceTo = (msAfterNow: number): void => {
    now = new Date(NOW.getTime() + msAfterNow);
    jest.setSystemTime(now);
  };
  return { repository, routeLine, advanceTo };
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers({ now: NOW });
});

afterEach(() => {
  jest.useRealTimers();
});

describe("BusHsscRouteLineService.findCurrent", () => {
  it("answers the stored revision and its line as stored", async () => {
    const { repository, routeLine } = setup();
    repository.storeRouteLine(hsscRouteLineFixture());

    const current = await routeLine.findCurrent();

    expect(current).toEqual({ revision: 1, path: hsscRouteLineFixture().path });
  });

  it("answers null when no line is stored", async () => {
    const { routeLine } = setup();

    expect(await routeLine.findCurrent()).toBeNull();
  });

  it("answers null when the stored line fails its schema", async () => {
    const { repository, routeLine } = setup();
    repository.storeRouteLine({ path: [[37.58, 126.99]] });

    expect(await routeLine.findCurrent()).toBeNull();
  });

  it("answers null when the read fails with nothing read before, logged at error as bus.hssc_route_line.read_failed", async () => {
    const { repository, routeLine } = setup();
    repository.failWith = new Error("atlas down");

    const current = await routeLine.findCurrent();

    expect(current).toBeNull();
    expect(mockedLogger.error.mock.calls.map(([fields]) => fields)).toEqual([expect.objectContaining({ event: "bus.hssc_route_line.read_failed" })]);
  });

  it("serves a push once the TTL has passed, and not before", async () => {
    const { repository, routeLine, advanceTo } = setup();
    repository.storeRouteLine(hsscRouteLineFixture());
    await routeLine.findCurrent();
    const moved = hsscRouteLineFixture();
    moved.path = moved.path.slice(0, 100);
    repository.storeRouteLine(moved);

    advanceTo(DATASET_CACHE_TTL_MS - 1);
    const before = await routeLine.findCurrent();
    advanceTo(DATASET_CACHE_TTL_MS + 1);
    const after = await routeLine.findCurrent();

    expect(before?.revision).toBe(1);
    expect(after).toEqual({ revision: 2, path: moved.path });
  });

  it("keeps the last good line through failed reloads inside the stale window, and null past it", async () => {
    const { repository, routeLine, advanceTo } = setup();
    repository.storeRouteLine(hsscRouteLineFixture());
    await routeLine.findCurrent();
    repository.failWith = new Error("atlas down");

    advanceTo(DATASET_CACHE_TTL_MS + 1);
    const inside = await routeLine.findCurrent();
    advanceTo(DATASET_CACHE_TTL_MS + DATASET_STALE_WINDOW_MS + 1);
    const past = await routeLine.findCurrent();

    expect(inside?.revision).toBe(1);
    expect(past).toBeNull();
  });
});
