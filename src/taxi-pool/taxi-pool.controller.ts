import { Controller, Get } from "@nestjs/common";
import { CacheControl } from "../http/cache-control.decorator";
import { TAXI_POOL_CACHE_CONTROL } from "./taxi-pool.constants";
import { TaxiPoolService } from "./taxi-pool.service";
import type { PlaceList } from "./taxi-pool.wire";

@Controller("taxi-pool")
export class TaxiPoolController {
  constructor(private readonly taxiPool: TaxiPoolService) {}

  @Get("places")
  @CacheControl(TAXI_POOL_CACHE_CONTROL)
  listPlaces(): Promise<PlaceList> {
    return this.taxiPool.listPlaces();
  }
}
