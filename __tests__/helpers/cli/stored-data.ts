import fs from "node:fs";
import path from "node:path";
import type { Db, MongoClient } from "mongodb";
import { storedJongroRouteDocuments } from "../bus/bus-registry";
import { storedJongroRoutePathDocuments } from "../bus/bus-route-path";
import { registryDoc7800 } from "../bus/topis-7800";
import { storeSubwayTimetablesFixture } from "../subway/timetables";

const NEST = path.join(__dirname, "../../nest");

export const DATABASES = {
  MONGO_CONTENT_DB_NAME: "content",
  MONGO_DB_NAME_BUS_CAMPUS: "bus_campus",
  MONGO_BUILDING_DB_NAME: "buildings",
  MONGO_EVENTMAP_DB_NAME: "eventmap",
} as const;

const FIXTURES: Record<string, string> = {
  "app-platform-gates": "app-config",
  "bus-lane-corridor": "bus",
  "bus-service-notices": "bus",
  "bus-stops": "bus",
  "campus-banners": "ui",
  "home-layout": "ui",
  "hssc-route-line": "bus",
  "jongro-route-attributes": "bus",
  "journey-routes": "journey",
  "map-layer-sets": "map",
  miniapps: "miniapps",
  "skku-rest-days": "calendar",
  "subway-station-coords": "subway",
  "subway-topology": "subway",
  "taxi-pool-places": "taxi-pool",
  "transit-layout": "ui",
};

const GAME = { id: "apple-game", entryUrl: "https://apple-game.game.skkuverse.com/", enabled: true, minHostProtocol: 1 };
const SAVED = { by: "seed@example.com", now: new Date("2026-12-01T00:00:00Z") };

function fixture(dataset: string, module: string): unknown {
  const { _about, ...data } = JSON.parse(fs.readFileSync(path.join(NEST, module, "fixtures", `${dataset}.dataset.json`), "utf8")) as Record<string, unknown>;
  void _about;
  return data;
}

const gate = (id: number, coordinates: [number, number]) => ({ _id: id as never, location: { type: "Point", coordinates } });

async function fill(client: MongoClient, suffix: string): Promise<void> {
  const db = (name: string): Db => client.db(`${name}${suffix}`);
  await Promise.all(Object.values(DATABASES).map((name) => db(name).dropDatabase()));
  const content = db(DATABASES.MONGO_CONTENT_DB_NAME);
  const datasets = [...Object.entries(FIXTURES).map(([name, module]) => [name, fixture(name, module)] as const), ["games", { games: [GAME] }] as const];
  await content.collection("datasets").insertMany(datasets.map(([name, data]) => ({ _id: name as never, revision: 1, data, updatedAt: SAVED.now, updatedBy: SAVED.by })));
  await storeSubwayTimetablesFixture(content, SAVED);
  const bus = db(DATABASES.MONGO_DB_NAME_BUS_CAMPUS);
  await bus.collection("jongro_routes").insertMany([...storedJongroRouteDocuments(), registryDoc7800()] as never[]);
  await bus.collection("jongro_route_paths").insertMany(storedJongroRoutePathDocuments() as never[]);
  await db(DATABASES.MONGO_BUILDING_DB_NAME).collection("buildings").insertMany([gate(1, [126.997131, 37.584865]), gate(7, [126.974074, 37.290649])] as never[]);
}

/** Fills the production and the development databases, and gives back what puts them as they were after a test. */
export async function storeEveryDataset(client: MongoClient): Promise<() => Promise<void>> {
  await fill(client, "");
  await fill(client, "_dev");
  const contents = ["", "_dev"].map((suffix) => client.db(`${DATABASES.MONGO_CONTENT_DB_NAME}${suffix}`));
  const filled = await Promise.all(contents.map(async (db) => ({ db, documents: await db.collection("datasets").find().toArray() })));
  return async () => {
    await Promise.all([
      ...filled.map(async ({ db, documents }) => {
        await db.collection("datasets").deleteMany({});
        await db.collection("datasets").insertMany(documents);
      }),
      ...contents.map((db) => db.collection("data_changes").deleteMany({})),
      client.db(DATABASES.MONGO_EVENTMAP_DB_NAME).collection("activations").deleteMany({}),
    ]);
  };
}
