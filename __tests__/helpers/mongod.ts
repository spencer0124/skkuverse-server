import net from "node:net";
import type { Db } from "mongodb";
import { MongoMemoryReplSet, MongoMemoryServer } from "mongodb-memory-server";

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

export interface TestLogin {
  user: string;
  password: string;
}

const MONGOD_ARGS = ["--setParameter", "ttlMonitorEnabled=false", "--nounixsocket"];

const authOf = (login?: TestLogin) => login && { auth: { enable: true, customRootName: login.user, customRootPwd: login.password } };

type Server = Pick<MongoMemoryServer, "stop"> & { getUri(): string };

const createServer = (port: number): Promise<Server> =>
  MongoMemoryServer.create({ instance: { ip: "127.0.0.1", port, portGeneration: false, launchTimeout: MONGOD_LAUNCH_TIMEOUT_MS, args: MONGOD_ARGS } });

class LoopbackReplicaSet extends MongoMemoryReplSet {
  /** Without this the memory server looks for a free port by listening on every address, which the network guard refuses. */
  protected override getInstanceOpts(...given: Parameters<MongoMemoryReplSet["getInstanceOpts"]>): ReturnType<MongoMemoryReplSet["getInstanceOpts"]> {
    return Object.assign(super.getInstanceOpts(...given), { portGeneration: false });
  }
}

/** `enableTestCommands` allows `failCommand`, with which a test holds or cuts one database command. */
async function createReplicaSet(ports: readonly number[], login?: TestLogin): Promise<Server> {
  const replicaSet = new LoopbackReplicaSet({
    instanceOpts: ports.map((port) => ({ port, launchTimeout: MONGOD_LAUNCH_TIMEOUT_MS })),
    replSet: { ...authOf(login), count: ports.length, ip: "127.0.0.1", storageEngine: "wiredTiger", args: [...MONGOD_ARGS, "--setParameter", "enableTestCommands=1"] },
  });
  await replicaSet.start();
  return replicaSet;
}

async function createOnLoopback(create: (port: number) => Promise<Server>, nextPort: () => Promise<number>, attempt = 1): Promise<Server> {
  const port = await nextPort();
  try {
    return await create(port);
  } catch (err) {
    if (attempt >= START_ATTEMPTS || !isPortTaken(err)) throw err;
    return createOnLoopback(create, nextPort, attempt + 1);
  }
}

export const startMongod = async (nextPort: () => Promise<number> = freeLoopbackPort): Promise<TestMongod> => pointConfigAt(await createOnLoopback(createServer, nextPort));

/** A replica set of one, as a transaction needs; its `uri` names the set, so a login goes in with `withLogin`. */
export const startReplicaSet = async (login?: TestLogin): Promise<TestMongod> => pointConfigAt(await createOnLoopback((port) => createReplicaSet([port], login), freeLoopbackPort));

/** Three members, for what only a majority of them can answer. */
export async function startThreeMembers(): Promise<TestMongod & { ports: number[] }> {
  let ports: number[] = [];
  const create = async (port: number): Promise<Server> => {
    ports = [port, await freeLoopbackPort(), await freeLoopbackPort()];
    return createReplicaSet(ports);
  };
  return { ...pointConfigAt(await createOnLoopback(create, freeLoopbackPort)), ports };
}

export function withLogin(uri: string, { user, password }: TestLogin): string {
  const url = new URL(uri);
  Object.assign(url, { username: user, password });
  url.searchParams.set("authSource", "admin");
  return url.href;
}

function pointConfigAt(server: Server): TestMongod {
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
