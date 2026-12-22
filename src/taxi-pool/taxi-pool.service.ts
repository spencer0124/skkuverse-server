import { Injectable } from "@nestjs/common";
import { Clock } from "../infra/clock";
import { createDatasetLoader, type DatasetLoader } from "../infra/dataset-loader";
import { TAXI_POOL_LOG_INTERVAL_MS } from "./taxi-pool.constants";
import type { DepartureSpotsDataset } from "./taxi-pool.schema";
import { TaxiPoolDepartureSpotsReadError, TaxiPoolDepartureSpotsUnavailableError } from "./taxi-pool.error";
import { TaxiPoolRepository } from "./taxi-pool.repository";
import type { DepartureSpotList } from "./taxi-pool.wire";

@Injectable()
export class TaxiPoolService {
  private readonly loader: DatasetLoader<DepartureSpotsDataset>;

  constructor(
    private readonly repository: TaxiPoolRepository,
    clock: Clock,
  ) {
    this.loader = createDatasetLoader({
      name: "taxi_pool.departure_spots",
      load: async () => (await this.repository.findDepartureSpots())?.data ?? null,
      clock,
      isReadError: (err): err is TaxiPoolDepartureSpotsReadError => err instanceof TaxiPoolDepartureSpotsReadError,
      toUnavailable: () => new TaxiPoolDepartureSpotsUnavailableError(),
      readFailedEvent: "taxi_pool.departure_spots.read_failed",
      logIntervalMs: TAXI_POOL_LOG_INTERVAL_MS,
    });
  }

  async listDepartureSpots(): Promise<DepartureSpotList> {
    const { departureSpots } = await this.loader.get();
    return { departureSpots: departureSpots.map((spot) => ({ id: spot.id, campus: spot.campus, label: spot.label })) };
  }
}
