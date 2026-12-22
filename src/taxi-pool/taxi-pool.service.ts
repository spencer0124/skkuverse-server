import { Injectable } from "@nestjs/common";
import { Clock } from "../infra/clock";
import { createDatasetLoader, type DatasetLoader } from "../infra/dataset-loader";
import { TAXI_POOL_LOG_INTERVAL_MS } from "./taxi-pool.constants";
import type { PlacesDataset } from "./taxi-pool.schema";
import { TaxiPoolPlacesReadError, TaxiPoolPlacesUnavailableError } from "./taxi-pool.error";
import { TaxiPoolRepository } from "./taxi-pool.repository";
import type { PlaceList } from "./taxi-pool.wire";

@Injectable()
export class TaxiPoolService {
  private readonly loader: DatasetLoader<PlacesDataset>;

  constructor(
    private readonly repository: TaxiPoolRepository,
    clock: Clock,
  ) {
    this.loader = createDatasetLoader({
      name: "taxi_pool.places",
      load: async () => (await this.repository.findPlaces())?.data ?? null,
      clock,
      isReadError: (err): err is TaxiPoolPlacesReadError => err instanceof TaxiPoolPlacesReadError,
      toUnavailable: () => new TaxiPoolPlacesUnavailableError(),
      readFailedEvent: "taxi_pool.places.read_failed",
      logIntervalMs: TAXI_POOL_LOG_INTERVAL_MS,
    });
  }

  async listPlaces(): Promise<PlaceList> {
    const { places } = await this.loader.get();
    return { places: places.map((place) => ({ id: place.id, label: place.label, group: place.group })) };
  }
}
