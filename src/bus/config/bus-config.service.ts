import { Injectable } from "@nestjs/common";
import crypto from "crypto";
import { WEBVIEW_ORIGIN } from "../../shared/webview-origin.constants";
import logger from "../../infra/logger";
import type { SupportedLang } from "../../infra/types";
import { TOPIS_ROUTES } from "../bus.constants";
import { BusRegistryService } from "../registry/bus-registry.service";
import type { RegistryRoute } from "../registry/bus-registry.types";
import { BusRouteAttributesService } from "../route-attributes/bus-route-attributes.service";
import type { RouteAttributesSnapshot } from "../route-attributes/bus-route-attributes.types";
import type { RoutePathStation } from "../route-path/bus-route-path.document";
import { BusRoutePathService } from "../route-path/bus-route-path.service";
import { BusStopsService } from "../stops/bus-stops.service";
import type { BusStopsSnapshot } from "../stops/bus-stops.types";
import { HAS_STOP_MAPS_BY_GROUP } from "./bus-config.config";
import { CAMPUS_SERVICE_IDS, COMMUTE_SERVICE_IDS, STOP_GROUP_IDS } from "./bus-config.constants";
import { toBusGroupIds, toBusGroups } from "./bus-config.mapper";
import { toJongroDirections, toLineStationDirections, toStationDirections } from "./bus-config.rules";
import type { AttributedJongroRoute, PlacedStation, StationDirection } from "./bus-config.types";
import type { BusGroup } from "./bus-config.wire";

interface GroupSources {
  routes: RegistryRoute[];
  attributes: RouteAttributesSnapshot | null;
  stops: BusStopsSnapshot;
  pathStationsByRouteId: ReadonlyMap<string, readonly RoutePathStation[]>;
}

type JongroSources = Omit<GroupSources, "stops">;

const NO_JONGRO_SOURCES: JongroSources = { routes: [], attributes: null, pathStationsByRouteId: new Map() };

const NO_STOPS: BusStopsSnapshot = { revision: 0, catalog: { stops: [], sequences: {} }, hssc: [], stopIdByArsId: new Map(), stopIdByTopisId: new Map(), stopAreas: [] };

@Injectable()
export class BusConfigService {
  private readonly etagCache = new Map<string, string>();
  private readonly warnedTransferKeys = new Set<string>();

  constructor(
    private readonly stops: BusStopsService,
    private readonly registry: BusRegistryService,
    private readonly routeAttributes: BusRouteAttributesService,
    private readonly routePaths: BusRoutePathService,
  ) {}

  listGroupIds(): string[] {
    return toBusGroupIds(TOPIS_ROUTES);
  }

  async getBusGroups(lang: SupportedLang = "ko"): Promise<BusGroup[]> {
    return this.toGroups(lang, await this.readSources());
  }

  async computeEtag(lang: SupportedLang = "ko"): Promise<string> {
    const sources = await this.readSources();
    const cacheKey = [lang, sources.attributes?.revision ?? "none", sources.stops.revision, ...this.routeKeysOf(sources, lang)].join(":");
    const cached = this.etagCache.get(cacheKey);
    if (cached) return cached;
    const etag = this.md5Etag(this.toGroups(lang, sources));
    this.etagCache.set(cacheKey, etag);
    return etag;
  }

  async getGroupById(id: string, lang: SupportedLang = "ko"): Promise<BusGroup | null> {
    return this.toGroups(lang, await this.readGroupSources(id)).find((g) => g.id === id) || null;
  }

  async findStationDirection(id: string, { stationIndex, stationsVersion }: PlacedStation, lang: SupportedLang): Promise<StationDirection | null> {
    return (await this.listStationDirections(id, stationsVersion, lang))[stationIndex] ?? null;
  }

  async listStationDirections(id: string, stationsVersion: string | null, lang: SupportedLang): Promise<Array<StationDirection | null>> {
    if (TOPIS_ROUTES.some((route) => route.id === id && !route.isListed)) return this.listUnlistedStationDirections(id, stationsVersion, lang).catch(() => []);
    const group = await this.getGroupById(id, lang).catch(() => null);
    return toStationDirections(group, stationsVersion);
  }

  async computeGroupEtag(id: string, lang: SupportedLang = "ko"): Promise<string | null> {
    const sources = await this.readGroupSources(id);
    const cacheKey = [id, lang, sources.attributes?.revision ?? "none", sources.stops.revision, ...this.routeKeysOf(sources, lang)].join(":");
    const cached = this.etagCache.get(cacheKey);
    if (cached) return cached;
    const group = this.toGroups(lang, sources).find((g) => g.id === id);
    if (!group) return null;
    const etag = this.md5Etag(group);
    this.etagCache.set(cacheKey, etag);
    return etag;
  }

  private async listUnlistedStationDirections(id: string, stationsVersion: string | null, lang: SupportedLang): Promise<Array<StationDirection | null>> {
    const [route, routePath] = await Promise.all([this.registry.routeOf(id), this.routePaths.findRoutePath(id)]);
    if (route.stationsVersion !== stationsVersion) return [];
    return toLineStationDirections(toJongroDirections(route.registryStations, routePath?.stations, lang));
  }

  private async readSources(): Promise<GroupSources> {
    const stops = await this.stops.current();
    const attributes = await this.routeAttributes.findCurrent();
    if (attributes === null) return { ...NO_JONGRO_SOURCES, stops };
    return { attributes, routes: await this.registry.listRoutes(), stops, pathStationsByRouteId: await this.readPathStations() };
  }

  private async readGroupSources(id: string): Promise<GroupSources> {
    const isJongroGroup = TOPIS_ROUTES.some((route) => route.isListed && route.id === id);
    const stops = isJongroGroup || STOP_GROUP_IDS.includes(id) ? await this.stops.current() : NO_STOPS;
    if (!isJongroGroup) return { ...NO_JONGRO_SOURCES, stops };
    await this.routeAttributes.attributesOf(id);
    return { attributes: await this.routeAttributes.current(), routes: await this.registry.listRoutes(), stops, pathStationsByRouteId: await this.readPathStations() };
  }

  private async readPathStations(): Promise<Map<string, readonly RoutePathStation[]>> {
    const routePaths = await this.routePaths.listRoutePaths().catch(() => null);
    return new Map(routePaths?.routePaths.map((routePath) => [routePath.routeId, routePath.stations]));
  }

  private routeKeysOf({ routes, pathStationsByRouteId }: GroupSources, lang: SupportedLang): string[] {
    return routes.map((route) => `${route.stationsVersion}/${JSON.stringify(toJongroDirections(route.registryStations, pathStationsByRouteId.get(route.id), lang))}`);
  }

  private toGroups(lang: SupportedLang, { routes, attributes, stops, pathStationsByRouteId }: GroupSources): BusGroup[] {
    const served = {
      campus: this.stops.servedSequences(stops, CAMPUS_SERVICE_IDS, { lang, hasStopMaps: HAS_STOP_MAPS_BY_GROUP.campus }),
      commute: this.stops.servedSequences(stops, COMMUTE_SERVICE_IDS, { lang, hasStopMaps: HAS_STOP_MAPS_BY_GROUP.commute }),
    };
    const jongroRoutes = this.toAttributedRoutes(routes, attributes).map((jongroRoute) => ({
      ...jongroRoute,
      directions: toJongroDirections(jongroRoute.route.registryStations, pathStationsByRouteId.get(jongroRoute.route.id), lang),
    }));
    return toBusGroups({ lang, stops: served, hsscStations: stops.hssc, aliases: stops, jongroRoutes, webviewOrigin: WEBVIEW_ORIGIN });
  }

  private toAttributedRoutes(routes: readonly RegistryRoute[], snapshot: RouteAttributesSnapshot | null): Array<Omit<AttributedJongroRoute, "directions">> {
    if (snapshot === null) return [];
    return routes.flatMap((route) => {
      const attributes = snapshot.attributesOf(route.id);
      if (attributes === undefined) return [];
      this.warnUnmatchedTransferLines({ route, attributes }, snapshot.revision);
      return [{ route, attributes }];
    });
  }

  private warnUnmatchedTransferLines({ route, attributes }: Omit<AttributedJongroRoute, "directions">, revision: number): void {
    const arsIds = new Set(route.stations.map((station) => station.stationNumber));
    const isNew = (arsId: string) => !arsIds.has(arsId) && !this.warnedTransferKeys.has(`${revision}:${route.id}:${arsId}`);
    const unmatched = Object.keys(attributes.transferLinesByArsId).filter(isNew);
    if (unmatched.length === 0) return;
    for (const arsId of unmatched) this.warnedTransferKeys.add(`${revision}:${route.id}:${arsId}`);
    logger.warn(
      { event: "bus.jongro.registry_unmatched_transfer", routeId: route.id, revision, arsIds: unmatched },
      "A stored transfer line names an ARS number no stored station has",
    );
  }

  private md5Etag(value: unknown): string {
    return `"${crypto.createHash("md5").update(JSON.stringify(value)).digest("hex")}"`;
  }
}
