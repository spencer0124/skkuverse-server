import net from "node:net";
import type { Db } from "mongodb";
import { MongoMemoryServer } from "mongodb-memory-server";

export const MONGOD_START_TIMEOUT_MS = 30_000;

export const MONGOD_STOP_TIMEOUT_MS = 20_000;

const MONGOD_LAUNCH_TIMEOUT_MS = 20_000;

export const APP_BOOT_TIMEOUT_MS = 15_000;

export interface TestMongod {
  readonly uri: string;
  stop(): Promise<void>;
}

export function freeLoopbackPort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address() as net.AddressInfo;
      server.close(() => resolve(port));
    });
  });
}

export const START_ATTEMPTS = 3;

const isPortTaken = (err: unknown): boolean => err instanceof Error && /already in use/i.test(err.message);

/** A root login; with one, the server holds every login to its rights. */
export interface TestLogin {
  user: string;
  password: string;
}

async function createOnLoopback(nextPort: () => Promise<number>, attempt: number, login?: TestLogin): Promise<MongoMemoryServer> {
  const port = await nextPort();
  try {
    return await MongoMemoryServer.create({
      ...(login && { auth: { enable: true, customRootName: login.user, customRootPwd: login.password } }),
      instance: {
        ip: "127.0.0.1",
        port,
        portGeneration: false,
        launchTimeout: MONGOD_LAUNCH_TIMEOUT_MS,
        args: ["--setParameter", "ttlMonitorEnabled=false", "--nounixsocket"],
      },
    });
  } catch (err) {
    if (attempt >= START_ATTEMPTS || !isPortTaken(err)) throw err;
    return createOnLoopback(nextPort, attempt + 1, login);
  }
}

export async function startMongod(nextPort: () => Promise<number> = freeLoopbackPort, login?: TestLogin): Promise<TestMongod> {
  const server = await createOnLoopback(nextPort, 1, login);
  const uri = server.getUri();
  const previousUrl = process.env.MONGO_URL;
  process.env.MONGO_URL = uri;
  return {
    uri,
    async stop(): Promise<void> {
      try {
        await server.stop({ doCleanup: true, force: true });
      } finally {
        if (previousUrl === undefined) delete process.env.MONGO_URL;
        else process.env.MONGO_URL = previousUrl;
      }
    },
  };
}

export function assertConfigReaches(mongod: TestMongod, configuredUrl: string): void {
  if (configuredUrl !== mongod.uri) {
    throw new Error(
      `src/infra/config.ts holds MONGO_URL ${configuredUrl}, not the test mongod ${mongod.uri}: ` +
        "it was loaded before startMongod(). Import src/ only as types and require() it in beforeAll.",
    );
  }
}

export async function clearCollections(db: Db): Promise<void> {
  const collections = await db.collections();
  await Promise.all(collections.map((collection) => collection.deleteMany({})));
}
