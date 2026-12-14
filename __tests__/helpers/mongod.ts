/**
 * A real `mongod` for boundary and characterization tests (ADR 0011, D6): one per test file, started in `beforeAll` by `startMongod()` and
 * stopped in `afterAll`. Jest runs a worker's files one after another, so this
 * is also one per worker at a time.
 *
 * src/infra/config.ts reads MONGO_URL when it is first imported, so a test calls
 * `startMongod()` before it loads any `src/` module: it imports `src/` only as
 * types at the top and `require()`s the rest in `beforeAll`.
 * `stop()` puts the previous MONGO_URL back.
 *
 * The binary is fetched by the package's postinstall during `npm ci`, never by
 * a test: `config.mongodbMemoryServer` in package.json pins the version (the
 * one Atlas runs) and turns runtime downloads off, so a missing binary fails
 * here with "could not find an valid binary path" instead of a download.
 *
 * mongodb-memory-server probes for a free port by listening on every address,
 * which the network guard refuses; the port is taken here on 127.0.0.1 and
 * handed over with port generation off. Another socket can take that port
 * before mongod binds it, so a start that finds it in use retries on a new one
 * (START_ATTEMPTS in all).
 *
 * The TTL monitor is off: it deletes on the real clock, and the tests write
 * timestamps from a frozen one, so a monitor pass could delete what a test
 * just wrote. No test relies on TTL deletion; specs pin the TTL indexes.
 */
import net from "node:net";
import type { Db } from "mongodb";
import { MongoMemoryServer } from "mongodb-memory-server";

/**
 * For the `beforeAll` that starts mongod and boots the app: a first start after
 * `npm ci` (macOS verifies a new binary) or a loaded CI worker can pass Jest's 5 s default.
 */
export const MONGOD_START_TIMEOUT_MS = 30_000;

/**
 * For the `afterAll` that stops mongod, which Jest cuts off at 5 s by default. One `stop()` (SIGINT, wait for exit,
 * remove the dbPath) took 0.2 s at rest and at most 1.2 s alone under 16 `yes` burners (load 43). Inside a full
 * `npm test` under the same burners (load above 100), 41 stops peaked at 2.6 s and `closeClient` at 67 ms,
 * and the dbPath removal added about 25 ms of that. The hook gets 8 times the worst of those.
 */
export const MONGOD_STOP_TIMEOUT_MS = 20_000;

/**
 * mongodb-memory-server's own launch limit, 10 s by default, inside the hook's MONGOD_START_TIMEOUT_MS: a loaded
 * deploy gate on 2026-11-01 failed transit-layout-dataset at 10 s while the hook still had 20 s left.
 */
const MONGOD_LAUNCH_TIMEOUT_MS = 20_000;

/** For a `beforeEach` that boots Nest apps against mongod. */
export const APP_BOOT_TIMEOUT_MS = 15_000;

export interface TestMongod {
  /** `mongodb://127.0.0.1:<port>/`, also set as MONGO_URL until `stop()`. */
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

async function createOnLoopback(nextPort: () => Promise<number>, attempt: number): Promise<MongoMemoryServer> {
  const port = await nextPort();
  try {
    return await MongoMemoryServer.create({
      instance: {
        ip: "127.0.0.1",
        port,
        portGeneration: false,
        launchTimeout: MONGOD_LAUNCH_TIMEOUT_MS,
        // WHY: tests reach mongod over loopback TCP, so it opens no unix socket under /tmp.
        args: ["--setParameter", "ttlMonitorEnabled=false", "--nounixsocket"],
      },
    });
  } catch (err) {
    if (attempt >= START_ATTEMPTS || !isPortTaken(err)) throw err;
    return createOnLoopback(nextPort, attempt + 1);
  }
}

/** `nextPort` picks each attempt's port: a free loopback port unless a test hands one in. */
export async function startMongod(nextPort: () => Promise<number> = freeLoopbackPort): Promise<TestMongod> {
  const server = await createOnLoopback(nextPort, 1);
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

/**
 * Throws when src/infra/config.ts was loaded before `startMongod()` (a static
 * import that reaches config, even through another module), so its MONGO_URL
 * points elsewhere and the app would hang on, or write to, another database.
 */
export function assertConfigReaches(mongod: TestMongod, configuredUrl: string): void {
  if (configuredUrl !== mongod.uri) {
    throw new Error(
      `src/infra/config.ts holds MONGO_URL ${configuredUrl}, not the test mongod ${mongod.uri}: ` +
        "it was loaded before startMongod(). Import src/ only as types and require() it in beforeAll.",
    );
  }
}

/**
 * Empties every collection of `db` and keeps its indexes: a read that hints an
 * index (notices' FORCE_INDEX) fails once the index is gone, and the app
 * creates its indexes only at boot.
 */
export async function clearCollections(db: Db): Promise<void> {
  const collections = await db.collections();
  await Promise.all(collections.map((collection) => collection.deleteMany({})));
}
