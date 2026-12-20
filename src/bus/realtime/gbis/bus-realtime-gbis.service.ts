import { Injectable } from "@nestjs/common";
import { Clock } from "../../../infra/clock";
import { createLogThrottle } from "../../../shared/log-throttle.util";
import logger from "../../../infra/logger";
import { REGIONAL_ROUTES } from "../../bus.constants";
import type { JongroRoute } from "../../bus.types";
import { BusRealtimeGbisClient } from "./bus-realtime-gbis.client";
import type { BusSeatsDocument } from "./bus-realtime-gbis.document";
import { BusRealtimeGbisRepository } from "./bus-realtime-gbis.repository";
import { isFreshSeats, isInServiceWindow } from "./bus-realtime-gbis.rules";

const NO_SEATS: ReadonlyMap<string, number> = new Map();
const READ_FAILED_LOG_INTERVAL_MS = 60_000;

@Injectable()
export class BusRealtimeGbisService {
  private readonly readFailedThrottle = createLogThrottle(READ_FAILED_LOG_INTERVAL_MS, () => this.clock.now().getTime());

  constructor(
    private readonly client: BusRealtimeGbisClient,
    private readonly repository: BusRealtimeGbisRepository,
    private readonly clock: Clock,
  ) {}

  async refresh(route: JongroRoute): Promise<void> {
    if (!isInServiceWindow(this.clock.now())) return;
    const seats = await this.client.fetchSeats(route);
    await this.repository.upsertSeats({ _id: route.id, seats, checkedAt: this.clock.now() });
  }

  async findSeatsLeft(routeId: string): Promise<ReadonlyMap<string, number>> {
    if (!REGIONAL_ROUTES.some((route) => route.id === routeId)) return NO_SEATS;
    const stored = await this.findStoredSeats(routeId);
    if (!stored || !isFreshSeats(stored.checkedAt, this.clock.now())) return NO_SEATS;
    return new Map(stored.seats.flatMap(({ vehicleId, seatsLeft }) => (seatsLeft === null ? [] : [[vehicleId, seatsLeft] as const])));
  }

  private async findStoredSeats(routeId: string): Promise<BusSeatsDocument | null> {
    try {
      return await this.repository.findSeats(routeId);
    } catch (err) {
      const ticket = this.readFailedThrottle.take(routeId);
      if (ticket) logger.warn({ event: "bus.gbis.read_failed", routeId, err, suppressed: ticket.suppressed }, "bus_seats unreadable: serving no seats");
      return null;
    }
  }
}
