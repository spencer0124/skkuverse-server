import { AsyncResource, executionAsyncId } from "node:async_hooks";
import dns from "node:dns";
import net from "node:net";

const LOOPBACK_HOSTS: ReadonlySet<string> = new Set(["localhost", "127.0.0.1", "::1"]);

type Connect = typeof net.Socket.prototype.connect;
type Listen = typeof net.Server.prototype.listen;
type Lookup = typeof dns.lookup;
type PromisesLookup = typeof dns.promises.lookup;

interface Originals {
  connect: Connect;
  listen: Listen;
  lookup: Lookup;
  promisesLookup: PromisesLookup;
}

// Jest blanks the stack of every error built in a realm it has torn down, so each file wraps the saved
// originals of net and dns afresh: a refusal is built in the running file's realm.
const ORIGINALS = Symbol.for("skkuverse.networkGuard.originals");
const PENDING = Symbol.for("skkuverse.networkGuard.pending");
const GUARDED = Symbol.for("skkuverse.networkGuard.guarded");

const CONNECT_ADVICE = "Tests reach loopback only (127.0.0.1, ::1, localhost); stub fetch, axios or the client instead.";
const LISTEN_ADVICE =
  'A test server listens on loopback only: call app.listen(0, "127.0.0.1") or server.listen(0, "127.0.0.1") ' +
  "before handing it to supertest, which otherwise listens on every address, where another local process " +
  "holding the same port on 127.0.0.1 can answer the request.";

export class NetworkGuardError extends Error {
  readonly code = "ENETWORKGUARD";

  constructor(readonly target: string, refused: string, advice: string) {
    super(`Network guard: refused ${refused}. ${advice}`);
    this.name = "NetworkGuardError";
  }
}

function originals(): Originals {
  const holder = net as unknown as Record<symbol, Originals | undefined>;
  holder[ORIGINALS] ??= {
    connect: net.Socket.prototype.connect,
    listen: net.Server.prototype.listen,
    lookup: dns.lookup,
    promisesLookup: dns.promises.lookup,
  };
  return holder[ORIGINALS];
}

function pendingRefusals(): NetworkGuardError[] {
  const holder = globalThis as unknown as Record<symbol, NetworkGuardError[] | undefined>;
  holder[PENDING] ??= [];
  return holder[PENDING];
}

export function isLoopbackHost(host: string): boolean {
  return LOOPBACK_HOSTS.has(host.toLowerCase().replace(/^\[(.*)\]$/, "$1"));
}

const realQueueMicrotask = globalThis.queueMicrotask;
const writeStderr = process.stderr.write.bind(process.stderr);

const FIRST_ASYNC_ID_OF_THIS_FILE = new AsyncResource("NetworkGuardFileStart").asyncId();

function isCallFromFinishedFile(): boolean {
  if (jest.isEnvironmentTornDown()) return true;
  const asyncId = executionAsyncId();
  return asyncId > 0 && asyncId < FIRST_ASYNC_ID_OF_THIS_FILE;
}

function reportStray(error: NetworkGuardError): void {
  const trace = error.stack !== undefined && error.stack !== "" ? error.stack : error.message;
  writeStderr(`${trace}\n(Made by code a finished test file left running, so it fails no test.)\n`);
}

type Door = (...args: never[]) => unknown;

function refuse(target: string, refused: string, advice: string, door: Door): NetworkGuardError {
  const error = new NetworkGuardError(target, refused, advice);
  Error.captureStackTrace(error, door);
  if (isCallFromFinishedFile()) {
    reportStray(error);
    return error;
  }
  const pending = pendingRefusals();
  pending.push(error);
  realQueueMicrotask(() => {
    const index = pending.indexOf(error);
    if (index === -1) return;
    pending.splice(index, 1);
    throw error;
  });
  return error;
}

export function takeBlockedConnections(): string[] {
  const pending = pendingRefusals();
  return pending.splice(0, pending.length).map((error) => error.target);
}

function connectTarget(args: readonly unknown[]): { host: string; port: unknown } | undefined {
  const [first, second] = args;
  // net.connect passes its already-normalized `[options, callback]` array as one argument.
  const options: unknown = Array.isArray(first) ? first[0] : first;
  if (typeof options === "object" && options !== null) {
    const { host, port, path } = options as { host?: unknown; port?: unknown; path?: unknown };
    if (typeof path === "string" && path !== "") return undefined;
    return { host: typeof host === "string" && host !== "" ? host : "localhost", port };
  }
  if (typeof options === "number" || (typeof options === "string" && /^\d+$/.test(options))) {
    return { host: typeof second === "string" && second !== "" ? second : "localhost", port: options };
  }
  return undefined;
}

function guardConnect(original: Connect): Connect {
  return function guardedConnect(this: net.Socket, ...args: unknown[]): net.Socket {
    const target = connectTarget(args);
    if (target && !isLoopbackHost(target.host)) {
      this.destroy();
      const address = `${target.host}:${String(target.port)}`;
      throw refuse(address, `connect to ${address}`, CONNECT_ADVICE, guardedConnect);
    }
    return Reflect.apply(original, this, args) as net.Socket;
  } as Connect;
}

function guardLookup<F extends Lookup | PromisesLookup>(original: F, via: string): F {
  const guarded = function guardedLookup(this: unknown, hostname: unknown, ...rest: unknown[]): unknown {
    if (typeof hostname === "string" && hostname !== "" && !isLoopbackHost(hostname)) {
      const error = refuse(hostname, `${via} to ${hostname}`, CONNECT_ADVICE, guardedLookup);
      if (via === "dns.promises.lookup") return Promise.reject(error);
      throw error;
    }
    return Reflect.apply(original, this, [hostname, ...rest]);
  };
  // util.promisify(dns.lookup) reads a symbol on the function to resolve `{ address, family }`.
  for (const symbol of Object.getOwnPropertySymbols(original)) {
    Object.defineProperty(guarded, symbol, Object.getOwnPropertyDescriptor(original, symbol) ?? {});
  }
  return guarded as unknown as F;
}

function listenTarget(args: readonly unknown[]): { host: string | undefined; port: unknown } | undefined {
  const [first, second] = args;
  const options: unknown = Array.isArray(first) ? first[0] : first;
  if (typeof options === "object" && options !== null) {
    const { host, port, path } = options as { host?: unknown; port?: unknown; path?: unknown };
    if (typeof path === "string" && path !== "") return undefined;
    return { host: typeof host === "string" && host !== "" ? host : undefined, port };
  }
  if (typeof options === "string" && !/^\d+$/.test(options)) return undefined;
  const port = typeof options === "number" || typeof options === "string" ? options : undefined;
  return { host: typeof second === "string" && second !== "" ? second : undefined, port };
}

function isOwnCodeFrame(line: string): boolean {
  return line.startsWith("at ") && line.includes("/") && !line.includes("node:") && !line.includes("/node_modules/");
}

function callerOf(door: Door): string {
  const site: { stack?: string } = {};
  Error.captureStackTrace(site, door);
  const frame = (site.stack ?? "").split("\n").map((line) => line.trim()).find(isOwnCodeFrame);
  return frame === undefined ? "an unknown caller" : frame.slice("at ".length);
}

function listenAddress({ host, port }: { host: string | undefined; port: unknown }): string {
  const shown = host === undefined ? "*" : host.includes(":") ? `[${host}]` : host;
  return `${shown}:${String(port ?? 0)}`;
}

function guardListen(original: Listen): Listen {
  return function guardedListen(this: net.Server, ...args: unknown[]): net.Server {
    const target = listenTarget(args);
    if (target && (target.host === undefined || !isLoopbackHost(target.host))) {
      const address = listenAddress(target);
      const on = target.host === undefined ? `every address (${address})` : address;
      throw refuse(address, `listen on ${on} from ${callerOf(guardedListen)}`, LISTEN_ADVICE, guardedListen);
    }
    return Reflect.apply(original, this, args) as net.Server;
  } as Listen;
}

function fetchTarget(input: unknown): string | undefined {
  const raw = typeof input === "object" && input !== null && "url" in input ? String(input.url) : String(input);
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return undefined;
  }
  const port = url.port !== "" ? url.port : url.protocol === "https:" ? "443" : "80";
  return isLoopbackHost(url.hostname) ? undefined : `${url.hostname}:${port}`;
}

function guardFetch(original: typeof fetch): typeof fetch {
  const guarded = function guardedFetch(input: Parameters<typeof fetch>[0], init?: RequestInit): Promise<Response> {
    const target = fetchTarget(input);
    if (target !== undefined) {
      return Promise.reject(refuse(target, `fetch to ${target}`, CONNECT_ADVICE, guardedFetch));
    }
    return original(input, init);
  };
  Object.defineProperty(guarded, GUARDED, { value: true });
  return guarded;
}

function installNetworkGuard(): void {
  const saved = originals();
  net.Socket.prototype.connect = guardConnect(saved.connect);
  net.Server.prototype.listen = guardListen(saved.listen);
  Object.assign(dns, { lookup: guardLookup(saved.lookup, "dns.lookup") });
  Object.assign(dns.promises, { lookup: guardLookup(saved.promisesLookup, "dns.promises.lookup") });
  const contextFetch = globalThis.fetch as (typeof fetch & { [GUARDED]?: true }) | undefined;
  if (contextFetch && !contextFetch[GUARDED]) globalThis.fetch = guardFetch(contextFetch);
}

installNetworkGuard();
