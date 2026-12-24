import { Injectable } from "@nestjs/common";
import { createCachedLoader, type CachedLoader } from "../../infra/cached-loader";
import { createLogThrottle } from "../../shared/log-throttle.util";
import { Clock } from "../../infra/clock";
import logger from "../../infra/logger";
import { TOPIS_ROUTES } from "../bus.constants";
import type { JongroRoute } from "../bus.types";
import { REGISTRY_TTL_MS } from "./bus-registry.constants";
import { BusRegistryBootstrappingError, BusRegistryMissingError } from "./bus-registry.error";
import type { StationServiceHours } from "./bus-registry.document";
import { toRegistryRoute, toRegistryStations, toStationServiceHours } from "./bus-registry.mapper";
import { BusRegistryRepository } from "./bus-registry.repository";
import {
  toAgreedTurnaroundTopisId,
  toBootstrapDecision,
  toChangedShare,
  toObservedStations,
  toStationDiff,
  toStationsVersion,
  toSyncDecision,
  toTurnaroundTopisId,
} from "./bus-registry.rules";
import type { ArrivalRowHours, ArrivalRowStation, ObservedStation, PendingObservation, RegistryRoute } from "./bus-registry.types";

interface Observation {
  stations: ObservedStation[];
  turnaroundTopisId: string;
  stationsVersion: string;
}

@Injectable()
export class BusRegistryService {
  private readonly loaders = new Map<string, CachedLoader<RegistryRoute>>();
  private readonly pendingByRouteId = new Map<string, PendingObservation>();
  private readonly heldVersions = new Set<string>();
  private readonly hoursLoaders = new Map<string, CachedLoader<StationServiceHours[]>>();
  private readonly writtenHoursByRouteId = new Map<string, string>();
  private readonly missingThrottle = createLogThrottle(REGISTRY_TTL_MS);

  constructor(
    private readonly repository: BusRegistryRepository,
    private readonly clock: Clock,
  ) {}

  listRoutes(): Promise<RegistryRoute[]> {
    return Promise.all(TOPIS_ROUTES.filter((route) => route.isListed).map((route) => this.routeOf(route.id)));
  }

  async routeOf(routeId: string): Promise<RegistryRoute> {
    try {
      return await this.loaderOf(routeId).get();
    } catch (err) {
      const ticket = err instanceof BusRegistryMissingError ? this.missingThrottle.take(routeId) : null;
      if (ticket) {
        logger.error(
          { event: "bus.jongro.registry_missing", routeId, suppressed: ticket.suppressed },
          "Jongro registry route missing: run `bin/skkuverse-server edit jongro-stop-list/<routeId>`",
        );
      }
      throw err;
    }
  }

  async findRouteOf(routeId: string): Promise<RegistryRoute | null> {
    try {
      return await this.loaderOf(routeId).get();
    } catch (err) {
      if (err instanceof BusRegistryMissingError) return null;
      throw err;
    }
  }

  async bootstrap(route: JongroRoute, arrivals: readonly ArrivalRowStation[], sightingTurnaroundIds: ReadonlyArray<string | undefined>): Promise<void> {
    const stations = toObservedStations(arrivals);
    const turnaroundTopisId = toAgreedTurnaroundTopisId(sightingTurnaroundIds);
    const decision = toBootstrapDecision({ stations, turnaroundTopisId, pending: this.pendingByRouteId.get(route.id) });
    if (decision.kind === "insert") return this.insert(route, { stations, turnaroundTopisId: decision.turnaroundTopisId, stationsVersion: decision.stationsVersion });
    if (decision.kind === "pending") this.pendingByRouteId.set(route.id, decision.pending);
    throw new BusRegistryBootstrappingError(route.id, this.pendingByRouteId.get(route.id)?.count ?? 0);
  }

  async observe(route: RegistryRoute, arrivals: readonly ArrivalRowStation[], sightingTurnaroundIds: ReadonlyArray<string | undefined>): Promise<void> {
    const stations = toObservedStations(arrivals);
    if (stations.length === 0) return;
    const turnaroundTopisId = toTurnaroundTopisId(sightingTurnaroundIds, route.turnaroundTopisId);
    const observation = { stations, turnaroundTopisId, stationsVersion: toStationsVersion(stations, turnaroundTopisId) };
    const decision = toSyncDecision({
      storedVersion: route.stationsVersion,
      observedVersion: observation.stationsVersion,
      pending: this.pendingByRouteId.get(route.id),
      changedShare: toChangedShare(route.registryStations, stations),
    });
    if (decision.kind === "unchanged") this.pendingByRouteId.delete(route.id);
    else if (decision.kind === "pending") this.pendingByRouteId.set(route.id, decision.pending);
    else if (decision.kind === "hold") this.hold(route, observation, decision.pending);
    else await this.apply(route, observation);
  }

  async observeServiceHours(route: RegistryRoute, arrivals: readonly ArrivalRowHours[]): Promise<void> {
    const hours = toStationServiceHours(arrivals);
    const key = JSON.stringify(hours);
    if (hours.length === 0 || this.writtenHoursByRouteId.get(route.id) === key) return;
    await this.repository.updateServiceHours(route.id, hours);
    this.writtenHoursByRouteId.set(route.id, key);
    this.hoursLoaderOf(route.id).clear();
  }

  listServiceHours(routeId: string): Promise<StationServiceHours[]> {
    return this.hoursLoaderOf(routeId).get();
  }

  private hoursLoaderOf(routeId: string): CachedLoader<StationServiceHours[]> {
    const existing = this.hoursLoaders.get(routeId);
    if (existing) return existing;
    const loader = createCachedLoader({ name: `jongro_routes.${routeId}.service_hours`, ttlMs: REGISTRY_TTL_MS, load: () => this.repository.listServiceHours(routeId) });
    this.hoursLoaders.set(routeId, loader);
    return loader;
  }

  private async insert(route: JongroRoute, observation: Observation): Promise<void> {
    this.pendingByRouteId.delete(route.id);
    const isInserted = await this.repository.insertRoute({ _id: route.id, ...observation, stations: toRegistryStations(observation.stations), syncedAt: this.clock.now() });
    this.loaderOf(route.id).clear();
    const fields = { code: route.code, stationsVersion: observation.stationsVersion };
    if (!isInserted) {
      logger.warn({ event: "bus.jongro.registry_bootstrap_conflict", ...fields }, "A Jongro registry route was stored before the bootstrap wrote; kept it");
      return;
    }
    logger.warn(
      { event: "bus.jongro.registry_bootstrapped", ...fields, turnaroundTopisId: observation.turnaroundTopisId, stationCount: observation.stations.length },
      "Bootstrapped a missing Jongro registry route from TOPIS: nothing to do, `bin/skkuverse-server list jongro-stop-list` shows it",
    );
  }

  private hold(route: RegistryRoute, observation: Observation, pending: PendingObservation): void {
    this.pendingByRouteId.set(route.id, pending);
    const heldKey = `${route.id}:${observation.stationsVersion}`;
    if (this.heldVersions.has(heldKey)) return;
    this.heldVersions.add(heldKey);
    logger.error(
      { event: "bus.jongro.registry_change_held", routeId: route.id, code: route.code, fromVersion: route.stationsVersion, toVersion: observation.stationsVersion, observed: observation.stations, ...toStationDiff(route.registryStations, observation.stations) },
      "Held a Jongro stop list change over 30% of the stops: run `bin/skkuverse-server edit jongro-stop-list/<routeId>` to compare and store it",
    );
  }

  private async apply(route: RegistryRoute, observation: Observation): Promise<void> {
    this.pendingByRouteId.delete(route.id);
    const isWritten = await this.repository.updateStations(route.id, route.stationsVersion, {
      stations: toRegistryStations(observation.stations),
      turnaroundTopisId: observation.turnaroundTopisId,
      stationsVersion: observation.stationsVersion,
      syncedAt: this.clock.now(),
    });
    this.loaderOf(route.id).clear();
    const versions = { code: route.code, fromVersion: route.stationsVersion, toVersion: observation.stationsVersion };
    if (!isWritten) {
      logger.warn({ event: "bus.jongro.registry_sync_conflict", ...versions }, "The Jongro registry changed before the sync wrote; nothing written");
      return;
    }
    logger.warn(
      { event: "bus.jongro.registry_synced", ...versions, fromTurnaroundTopisId: route.turnaroundTopisId, toTurnaroundTopisId: observation.turnaroundTopisId, ...toStationDiff(route.registryStations, observation.stations) },
      "Synced a Jongro route's stations from TOPIS",
    );
  }

  private loaderOf(routeId: string): CachedLoader<RegistryRoute> {
    const existing = this.loaders.get(routeId);
    if (existing) return existing;
    const loader = createCachedLoader({ name: `jongro_routes.${routeId}`, ttlMs: REGISTRY_TTL_MS, load: () => this.loadRoute(routeId) });
    this.loaders.set(routeId, loader);
    return loader;
  }

  private async loadRoute(routeId: string): Promise<RegistryRoute> {
    const identity = TOPIS_ROUTES.find((entry) => entry.id === routeId);
    if (identity === undefined) throw new Error(`Unknown Jongro route ${routeId}`);
    const doc = await this.repository.findRoute(routeId);
    if (doc === null) throw new BusRegistryMissingError(routeId);
    return toRegistryRoute(identity, doc);
  }
}
