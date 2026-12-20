import { Injectable } from "@nestjs/common";
import { SubwayCountdownService } from "../countdown/subway-countdown.service";
import { toStationArrivals } from "./subway-estimate.rules";
import type { EstimateInput, StationArrivals, TrainArrival } from "./subway-estimate.types";

@Injectable()
export class SubwayEstimateService {
  constructor(private readonly countdown: SubwayCountdownService) {}

  estimateArrivals(input: Omit<EstimateInput, "isTracked">): StationArrivals {
    return toStationArrivals({ ...input, countdownRows: this.countdown.listFirstPublishedRows(input.countdownRows), isTracked: true });
  }

  listScheduledArrivals(input: Pick<EstimateInput, "platformId" | "direction" | "trains" | "now">): TrainArrival[] {
    return toStationArrivals({ ...input, histories: new Map(), countdownRows: [], isTracked: false }).arrivals;
  }
}
