import { MongoClient, type MongoClientOptions } from "mongodb";
import config from "./config";

export const HOT_READ_MAX_TIME_MS = 3_000;

export function mongoClientOptions(
  role: string = config.role(),
): MongoClientOptions {
  return {
    maxPoolSize: 5,
    minPoolSize: 1,
    serverSelectionTimeoutMS: 5_000,
    connectTimeoutMS: 5_000,
    ...(role === "api" ? { waitQueueTimeoutMS: 2_000 } : {}),
  };
}

let client: MongoClient | undefined;

function getClient(): MongoClient {
  if (!client) {
    client = new MongoClient(config.mongo.url, mongoClientOptions());
  }
  return client;
}

async function closeClient(): Promise<void> {
  if (client) {
    await client.close();
    client = undefined;
  }
}

async function ping(): Promise<void> {
  await getClient().db("admin").command({ ping: 1 });
}

export { getClient, closeClient, ping };
