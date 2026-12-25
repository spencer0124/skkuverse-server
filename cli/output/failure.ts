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

export class UnansweredCommit extends Error {
  constructor(override readonly cause: unknown) {
    super("no answer to a commit");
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

/** `redact` goes over what this program did not write itself: a trace, and the words of a command nobody knows. */
export function toStop(thrown: unknown, { help, history, redact }: { help: string; history: string; redact: (text: string) => string }): StopDetails {
  if (thrown instanceof Stop) return thrown.details;
  if (thrown instanceof UnansweredCommit) {
    const { cause } = thrown;
    const what = cause instanceof Stop ? cause.details.why : "the connection broke, or too few members of the database answered,";
    return { answer: "failed", why: `${what} while the change was stored, and the database never said whether it is; the newest change in the history tells`, wrote: "unknown", next: [history] };
  }
  const error = (thrown ?? {}) as AnyError;
  if (error.oclif !== undefined) return { ...usageStop({ message: redact(error.message ?? "") }), next: [help] };
  if (isDriverError(error)) return driverStop(error);
  const stack = redact(String(error.stack ?? thrown)).split("\n").slice(0, SHOWN_STACK_LINES);
  return { answer: "failed", why: "this is a bug in the data CLI", problems: stack.map((line) => ({ thing: "", path: "", message: line.trim() })) };
}
