jest.mock("../infra/logger", () => ({ info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() }));
import { FakeTaxiPoolRepository } from "../../__tests__/helpers/fakes/taxi-pool/taxi-pool.repository.fake";
import { asReal } from "../../__tests__/helpers/fakes/public-of";
import { placesDataset } from "../../__tests__/helpers/taxi-pool/places-fixture";
import type { Clock } from "../infra/clock";
import { DATASET_CACHE_TTL_MS } from "../shared/dataset.constants";
import { TaxiPoolPlacesUnavailableError } from "./taxi-pool.error";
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

describe("TaxiPoolService.listPlaces", () => {
  it("serves every stored place in the dataset's order", async () => {
    const { repository, taxiPool } = setup();
    repository.storePlaces(placesDataset());

    const list = await taxiPool.listPlaces();

    expect(list).toEqual(placesDataset());
    expect(list.places.map((place) => place.id)).toEqual(placesDataset().places.map((place) => place.id));
  });

  it("reads the dataset once for requests inside the TTL", async () => {
    const { repository, taxiPool, advanceTo } = setup();
    repository.storePlaces(placesDataset());

    await taxiPool.listPlaces();
    advanceTo(DATASET_CACHE_TTL_MS - 1);
    await taxiPool.listPlaces();

    expect(repository.readCount).toBe(1);
  });

  it("serves a push once the TTL has passed, and not before", async () => {
    const { repository, taxiPool, advanceTo } = setup();
    repository.storePlaces(placesDataset());
    await taxiPool.listPlaces();
    const pushed = placesDataset();
    pushed.places.pop();
    repository.storePlaces(pushed);

    advanceTo(DATASET_CACHE_TTL_MS - 1);
    const before = await taxiPool.listPlaces();
    advanceTo(DATASET_CACHE_TTL_MS + 1);
    const after = await taxiPool.listPlaces();

    expect(before.places).toHaveLength(11);
    expect(after).toEqual(pushed);
  });

  it("keeps the last good revision through a failed reload", async () => {
    const { repository, taxiPool, advanceTo } = setup();
    repository.storePlaces(placesDataset());
    await taxiPool.listPlaces();
    repository.failWith = new Error("server selection timed out");

    advanceTo(DATASET_CACHE_TTL_MS + 1);
    const list = await taxiPool.listPlaces();

    expect(list).toEqual(placesDataset());
  });

  it.each([
    ["no stored dataset", (repository: FakeTaxiPoolRepository) => void repository],
    ["a stored dataset that fails the schema", (repository: FakeTaxiPoolRepository) => void repository.storePlaces({ places: [{ id: "nsc-main-gate" }] })],
    ["a failed read", (repository: FakeTaxiPoolRepository) => void (repository.failWith = new Error("server selection timed out"))],
  ])("throws TaxiPoolPlacesUnavailableError with %s and nothing read before", async (_case, arrange) => {
    const { repository, taxiPool } = setup();
    arrange(repository);

    await expect(taxiPool.listPlaces()).rejects.toBeInstanceOf(TaxiPoolPlacesUnavailableError);
  });
});
