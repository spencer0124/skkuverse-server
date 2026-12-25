import type { ClientSession, TransactionOptions } from "mongodb";
import { Interruption } from "../interruption";
import { Stop } from "../output/answer";
import { deniedStop, UnansweredCommit } from "../output/failure";
import type { State } from "./state";

const OPTIONS: TransactionOptions = { readConcern: { level: "snapshot" }, writeConcern: { w: "majority" }, readPreference: "primary", maxCommitTimeMS: 20_000 };

const LONGEST_WORK_MS = 30_000;
/** The database gives up the transaction of a killed process after 60 s, and looks for such ones every 30 s. */
const LONGEST_WAIT_MS = 100_000;
const LONGEST_PAUSE_MS = 250;
/** An election of another primary takes about 10 s; who sent a signal does not wait that long. */
const LONGEST_LOOKUP_MS = 12_000;
const LONGEST_LOOKUP_ONCE_STOPPED_MS = 5_000;
const LONGEST_ENDING_MS = 3_000;
const MAX_BROKEN_TRIES = 3;

const WRITE_CONFLICT = 112;
const NO_ANSWER = /^Mongo(?:Network|ServerSelection|Topology)/;
const SERVER_REFUSAL = /^Mongo(?:Server|BulkWrite)Error$/;

interface DatabaseError {
  name?: string;
  code?: unknown;
  hasErrorLabel?(label: string): boolean;
}

const said = (error: unknown): DatabaseError => (error ?? {}) as DatabaseError;

const isUndone = (error: unknown): boolean => said(error).hasErrorLabel?.("TransientTransactionError") === true;

const isOvertaken = (error: unknown): boolean => said(error).code === WRITE_CONFLICT;

const mayPass = (error: unknown): boolean => isUndone(error) || NO_ANSWER.test(said(error).name ?? "");

const pause = (longestMs: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, Math.random() * longestMs));

async function inTime<T>(work: Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Stop({ answer: "failed", why: `the database took more than ${LONGEST_WORK_MS / 1000} s, so the change was given up` })), LONGEST_WORK_MS);
  });
  try {
    return await Promise.race([work, late]);
  } finally {
    clearTimeout(timer);
  }
}

const unlessLater = async <T>(work: Promise<T>, longestMs: number): Promise<T | null> => {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), longestMs);
  });
  return Promise.race([work.catch(() => null), late]).finally(() => clearTimeout(timer));
};

/** Null when nobody can tell yet, not when nothing is stored. */
async function lookUp<T>(findStored: () => Promise<T | null>, longestMs: number): Promise<T | null> {
  const giveUpAt = Date.now() + longestMs;
  for (;;) {
    const found = await unlessLater(findStored(), Math.max(0, giveUpAt - Date.now()));
    if (found !== null || Date.now() >= giveUpAt) return found;
    await pause(LONGEST_PAUSE_MS);
  }
}

/** Asked again, a commit does nothing twice: the database answers what became of it. */
async function commit(transaction: ClientSession): Promise<void> {
  for (let brokenTries = 1; ; brokenTries += 1) {
    try {
      await transaction.commitTransaction();
      return;
    } catch (error) {
      if (isUndone(error)) throw error;
      if (brokenTries === MAX_BROKEN_TRIES) throw new UnansweredCommit(error);
      await pause(LONGEST_PAUSE_MS);
    }
  }
}

function lastWord(error: unknown): unknown {
  if (isOvertaken(error)) {
    return new Stop({ answer: "failed", why: `other changes kept coming first for ${LONGEST_WAIT_MS / 1000} s, or one was killed while it was stored and still holds its place; that ends by itself within two minutes` });
  }
  const denied = deniedStop(error);
  if (denied !== null) return new Stop(denied);
  const { name = "", code } = said(error);
  if (mayPass(error) || !SERVER_REFUSAL.test(name)) return error;
  return new Stop({ answer: "refused", why: `the database refuses what this change would store (${name} ${String(code)}), and a second try would end the same` });
}

/**
 * Runs `work` in one transaction, so that everything it writes is stored or nothing is. It runs again, from its first
 * read, when something it wrote was changed by others after that read, or when the connection broke. `findStored` looks
 * for what it stored, among what no failover takes back, when the database never said whether it did. A signal ends it
 * all: before the commit nothing is stored, and after it the same look tells.
 */
export async function inOneTransaction<T>(state: State, work: (inside: State) => Promise<T>, findStored: () => Promise<T | null>): Promise<T> {
  const giveUpAt = Date.now() + LONGEST_WAIT_MS;
  const { interruption = new Interruption() } = state.session;
  interruption.handOver();
  for (let brokenTries = 0; ; ) {
    interruption.throwIfStopped();
    const transaction = state.startTransactionSession();
    let isSent = false;
    try {
      transaction.startTransaction(OPTIONS);
      const done = await interruption.orStopped(inTime(work(state.within(transaction))));
      interruption.throwIfStopped();
      isSent = true;
      await interruption.orStopped(commit(transaction));
      return done;
    } catch (thrown) {
      const error = isSent && thrown === interruption.stop ? new UnansweredCommit(thrown) : thrown;
      if (error instanceof UnansweredCommit) {
        const stored = await lookUp(findStored, interruption.stop === null ? LONGEST_LOOKUP_MS : LONGEST_LOOKUP_ONCE_STOPPED_MS);
        if (stored !== null) return stored;
        throw error;
      }
      interruption.throwIfStopped();
      if (!isOvertaken(error)) brokenTries += 1;
      if (!mayPass(error) || brokenTries === MAX_BROKEN_TRIES || Date.now() > giveUpAt) throw lastWord(error);
    } finally {
      await unlessLater(transaction.endSession(), LONGEST_ENDING_MS);
    }
    await pause(LONGEST_PAUSE_MS);
  }
}
