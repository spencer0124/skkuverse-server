import type { StopAliases } from "../../bus.types";
import type { RegistryRoute } from "../../registry/bus-registry.types";

export interface JongroVehicleStates {
  standingStationIndexById: ReadonlyMap<string, number>;
  lastBusIds: ReadonlySet<string>;
  namedVehicleIds: ReadonlySet<string>;
}

export interface JongroStationContext {
  route: RegistryRoute;
  aliases: StopAliases;
  states: JongroVehicleStates;
}
