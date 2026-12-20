import { Injectable } from "@nestjs/common";
import type { JongroArrivalBus } from "../../cache/bus-cache.document";
import { BusRouteAttributesService } from "../../route-attributes/bus-route-attributes.service";
import type { RealtimeArrival } from "../group/bus-realtime-group.wire";
import { toRealtimeArrival, toRouteArrival, toTravelSeconds } from "./bus-realtime-arrival.rules";
import type { RouteArrivalFacts, TimedArrival } from "./bus-realtime-arrival.types";

@Injectable()
export class BusRealtimeArrivalService {
  constructor(private readonly routeAttributes: BusRouteAttributesService) {}

  async seatCountOf(routeId: string): Promise<number> {
    return (await this.routeAttributes.attributesOf(routeId)).seatCount;
  }

  toArrivals(buses: readonly JongroArrivalBus[], seatCount: number | null): RealtimeArrival[] {
    return buses.filter((bus) => bus.arrmsg.trim() !== "").map((bus) => toRealtimeArrival(bus, seatCount));
  }

  toTimedArrivals(buses: readonly JongroArrivalBus[], route: RouteArrivalFacts): TimedArrival[] {
    return buses.filter((bus) => bus.arrmsg.trim() !== "").map((bus) => ({ bus, arrival: toRouteArrival(bus, route), travelSeconds: toTravelSeconds(bus) }));
  }
}
