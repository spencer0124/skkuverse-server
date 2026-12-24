import { type StopDetails, Stop } from "./answer";

const AUTHENTICATION_FAILED = 18;
const UNAUTHORIZED = 13;
const ATLAS_ERROR = 8000;
const NETWORK_CODES = /^(?:E(?:AI_AGAIN|CONN\w+|HOSTUNREACH|NETUNREACH|NOTFOUND|PIPE|TIMEOUT|TIMEDOUT|SERVFAIL|REFUSED|NODATA))$/;
const SHOWN_STACK_LINES = 5;

interface AnyError {
  name?: string;
  message?: string;
  code?: unknown;
  stack?: string;
  oclif?: unknown;
}

const DENIED_ACTION = /not allowed to do action \[(\w+)\] on \[[^\].]+\.([\w.-]+)\]/;

const isDriverError = ({ name, code }: AnyError): boolean => /^(?:Mongo|BSON)/.test(name ?? "") || (typeof code === "string" && NETWORK_CODES.test(code));

/** A write stopped after it had begun, so what is stored is not known. */
export class InterruptedWrite extends Error {
  constructor(
    readonly change: number,
    override readonly cause: unknown,
  ) {
    super(`change ${change} was interrupted`);
  }
}

/**
 * The login lacks a right, which no second try will give it. A hosted cluster reports it under the code it also uses
 * for a wrong password, so there only the words of the message tell the two apart.
 */
export function deniedStop(thrown: unknown): StopDetails | null {
  const { code, message = "" } = (thrown ?? {}) as AnyError;
  const isDenied = code === UNAUTHORIZED || (code === ATLAS_ERROR && /not allowed to do action/.test(message));
  if (!isDenied) return null;
  const [, action, collection] = DENIED_ACTION.exec(message) ?? [];
  const what = action === undefined ? "do this operation on this collection" : `do "${action}" on the collection ${collection}`;
  return { answer: "refused", why: `the database login this command runs with may not ${what}; it takes a login that has that right` };
}

/** Never the driver's own message: it may name the database's address. */
function driverStop(error: AnyError): StopDetails {
  const denied = deniedStop(error);
  if (denied !== null) return denied;
  const kind = [error.name, typeof error.code === "number" || typeof error.code === "string" ? String(error.code) : ""].filter(Boolean).join(" ");
  if (error.code === AUTHENTICATION_FAILED || error.code === ATLAS_ERROR) return { answer: "refused", why: `the database refused the login in MONGO_URL (${kind})` };
  return { answer: "failed", why: `the database did not answer (${kind}); your files are as they were` };
}

function usageStop({ message = "" }: AnyError): StopDetails {
  const [why = "", ...rest] = message.replace(/\n?See more help with --help/, "").split("\n");
  return { answer: "refused", why: [why, ...rest.map((line) => line.trim())].filter(Boolean).join("; ").replace(/\.$/, "") };
}

export function toStop(thrown: unknown, { help, history }: { help: string; history: string }): StopDetails {
  if (thrown instanceof Stop) return thrown.details;
  if (thrown instanceof InterruptedWrite) {
    const why = isDriverError(thrown.cause as AnyError) ? driverStop(thrown.cause as AnyError).why : toStop(thrown.cause, { help, history }).why;
    return { answer: "failed", why: `change ${thrown.change} stopped on the way: ${why}`, wrote: "unknown", next: [history] };
  }
  const error = (thrown ?? {}) as AnyError;
  if (error.oclif !== undefined) return { ...usageStop(error), next: [help] };
  if (isDriverError(error)) return driverStop(error);
  const stack = String(error.stack ?? thrown).split("\n").slice(0, SHOWN_STACK_LINES);
  return { answer: "failed", why: "this is a bug in the data CLI", problems: stack.map((line) => ({ thing: "", path: "", message: line.trim() })) };
}
