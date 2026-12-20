import type { Collection, Document } from "mongodb";
import { getClient } from "./db";
import logger from "./logger";
import { envRole, isPollingRole } from "./required-env";

export function mongoCollection<T extends Document>(dbName: string, name: string): Collection<T> {
  return getClient().db(dbName).collection<T>(name);
}

export interface EnsureIndexesOptions {
  attempts?: number;
  backoffMs?: number;
  // A read that hints an index fails when the index is missing, with no fallback to a full scan.
  failLevel?: "warn" | "error";
}

type Outcome = { failed: false } | { failed: true; err: unknown };

async function tryCreate(create: () => Promise<unknown>): Promise<Outcome> {
  try {
    await create();
    return { failed: false };
  } catch (err) {
    return { failed: true, err };
  }
}

async function runIndexSetup(
  scope: string,
  create: () => Promise<unknown>,
  { attempts = 1, backoffMs = 1_000, failLevel = "warn" }: EnsureIndexesOptions,
): Promise<void> {
  for (let attempt = 1; ; attempt++) {
    const outcome = await tryCreate(create);
    if (!outcome.failed) {
      logger.info({ event: `${scope}.indexes.ensured` }, "Indexes ensured");
      return;
    }
    if (attempt >= attempts) {
      logger[failLevel]({ event: `${scope}.indexes.failed`, err: outcome.err, attempts }, "Index setup failed");
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, backoffMs * attempt));
  }
}

const nextTurn = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

export function ensureIndexesAtBoot(
  scope: string,
  create: () => Promise<unknown>,
  options: EnsureIndexesOptions = {},
): Promise<void> {
  if (!isPollingRole(envRole(process.env))) return Promise.resolve();
  return Promise.race([runIndexSetup(scope, create, options), nextTurn()]);
}
