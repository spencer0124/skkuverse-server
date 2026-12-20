import { Injectable } from "@nestjs/common";
import type { Collection } from "mongodb";
import config from "../../infra/config";
import { HOT_READ_MAX_TIME_MS } from "../../infra/db";
import { mongoCollection } from "../../infra/mongo";
import type { JongroRouteDocument, StationServiceHours } from "./bus-registry.document";
import { jongroRouteDocument, jongroRouteServiceHours } from "./bus-registry.schema";

type StoredRoute = Omit<JongroRouteDocument, "_id">;

const ROUTE_PROJECTION = { stations: 1, turnaroundTopisId: 1, stationsVersion: 1, syncedAt: 1 } as const;

@Injectable()
export class BusRegistryRepository {
  async insertRoute({ _id, ...route }: JongroRouteDocument): Promise<boolean> {
    const result = await this.routes().updateOne({ _id }, { $setOnInsert: route }, { upsert: true });
    return result.upsertedCount === 1;
  }

  async findRoute(routeId: string): Promise<JongroRouteDocument | null> {
    const doc = await this.routes().findOne({ _id: routeId }, { projection: ROUTE_PROJECTION, maxTimeMS: HOT_READ_MAX_TIME_MS });
    return doc === null ? null : jongroRouteDocument.parse(doc);
  }

  async updateStations(routeId: string, fromVersion: string, route: StoredRoute): Promise<boolean> {
    const result = await this.routes().updateOne({ _id: routeId, stationsVersion: fromVersion }, { $set: route });
    return result.matchedCount === 1;
  }

  async listServiceHours(routeId: string): Promise<StationServiceHours[]> {
    const doc = await this.routes().findOne({ _id: routeId }, { projection: { serviceHours: 1 }, maxTimeMS: HOT_READ_MAX_TIME_MS });
    return doc === null ? [] : (jongroRouteServiceHours.parse(doc).serviceHours ?? []);
  }

  async updateServiceHours(routeId: string, serviceHours: readonly StationServiceHours[]): Promise<void> {
    await this.routes().updateOne({ _id: routeId }, { $set: { serviceHours: [...serviceHours] } });
  }

  private routes(): Collection<JongroRouteDocument> {
    return mongoCollection<JongroRouteDocument>(config.mongo.dbName, config.mongo.collections.jongroRoutes);
  }
}
