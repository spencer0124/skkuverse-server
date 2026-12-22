jest.mock("../infra/logger", () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }));
import { FakeTaxiPoolRepository } from "../../__tests__/helpers/fakes/taxi-pool/taxi-pool.repository.fake";
import { asReal } from "../../__tests__/helpers/fakes/public-of";
import { departureSpotsDataset } from "../../__tests__/helpers/taxi-pool/departure-spots-fixture";
import type { Clock } from "../infra/clock";
import { DATASET_CACHE_TTL_MS } from "../shared/dataset.constants";
import { TaxiPoolDepartureSpotsUnavailableError } from "./taxi-pool.error";
import type { TaxiPoolRepository } from "./taxi-pool.repository";
import { TaxiPoolService } from "./taxi-pool.service";

const NOW = new Date("2026-12-22T04:00:00.000Z");

function setup() {
  let now = NOW;
  const clock: Clock = { now: () => now };
  const repository = new FakeTaxiPoolRepository();
  const taxiPool = new TaxiPoolService(asReal<TaxiPoolRepository>(repository), clock);
  const advanceTo = (msAfterNow: number): void => {
    now = new Date(NOW.getTime() + msAfterNow);
    jest.setSystemTime(now);
  };
  return { repository, taxiPool, advanceTo };
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.useFakeTimers({ now: NOW });
});

afterEach(() => {
  jest.useRealTimers();
});

describe("TaxiPoolService.listDepartureSpots", () => {
  it("serves every stored spot in the dataset's order", async () => {
    const { repository, taxiPool } = setup();
    repository.storeDepartureSpots(departureSpotsDataset());

    const list = await taxiPool.listDepartureSpots();

    expect(list).toEqual(departureSpotsDataset());
    expect(list.departureSpots.map((spot) => spot.id)).toEqual(departureSpotsDataset().departureSpots.map((spot) => spot.id));
  });

  it("reads the dataset once for requests inside the TTL", async () => {
    const { repository, taxiPool, advanceTo } = setup();
    repository.storeDepartureSpots(departureSpotsDataset());

    await taxiPool.listDepartureSpots();
    advanceTo(DATASET_CACHE_TTL_MS - 1);
    await taxiPool.listDepartureSpots();

    expect(repository.readCount).toBe(1);
  });

  it("serves a push once the TTL has passed, and not before", async () => {
    const { repository, taxiPool, advanceTo } = setup();
    repository.storeDepartureSpots(departureSpotsDataset());
    await taxiPool.listDepartureSpots();
    const pushed = departureSpotsDataset();
    pushed.departureSpots.pop();
    repository.storeDepartureSpots(pushed);

    advanceTo(DATASET_CACHE_TTL_MS - 1);
    const before = await taxiPool.listDepartureSpots();
    advanceTo(DATASET_CACHE_TTL_MS + 1);
    const after = await taxiPool.listDepartureSpots();

    expect(before.departureSpots).toHaveLength(7);
    expect(after).toEqual(pushed);
  });

  it("keeps the last good revision through a failed reload", async () => {
    const { repository, taxiPool, advanceTo } = setup();
    repository.storeDepartureSpots(departureSpotsDataset());
    await taxiPool.listDepartureSpots();
    repository.failWith = new Error("server selection timed out");

    advanceTo(DATASET_CACHE_TTL_MS + 1);
    const list = await taxiPool.listDepartureSpots();

    expect(list).toEqual(departureSpotsDataset());
  });

  it.each([
    ["no stored dataset", (repository: FakeTaxiPoolRepository) => void repository],
    ["a stored dataset that fails the schema", (repository: FakeTaxiPoolRepository) => void repository.storeDepartureSpots({ departureSpots: [{ id: "nsc-main-gate" }] })],
    ["a failed read", (repository: FakeTaxiPoolRepository) => void (repository.failWith = new Error("server selection timed out"))],
  ])("throws TaxiPoolDepartureSpotsUnavailableError with %s and nothing read before", async (_case, arrange) => {
    const { repository, taxiPool } = setup();
    arrange(repository);

    await expect(taxiPool.listDepartureSpots()).rejects.toBeInstanceOf(TaxiPoolDepartureSpotsUnavailableError);
  });
});
