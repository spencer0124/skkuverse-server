// Loaded ahead of a comparison server's build (node -r <this> <build>/dist/src/main.js). It gives the comparison what
// src/ does not offer, in the built output, so that a build of an older commit takes it too.
const net = require("node:net");
const { createRequire } = require("node:module");
const path = require("node:path");
const { isMainThread } = require("node:worker_threads");
const { watchFunctions } = require("./coverage");

const report = (message) => process.send?.(message);

function stopClock(fromBuild) {
  const now = Date.parse(process.env.VERIFY_NOW);
  if (!Number.isFinite(now)) throw new Error(`VERIFY_NOW is not an instant: ${process.env.VERIFY_NOW}`);
  fromBuild("./infra/clock").Clock.prototype.now = () => new Date(now);
}

// The request list asks more in a minute than the local limit lets one address ask.
function liftRateLimit(fromBuild) {
  const limiter = fromBuild("express-rate-limit");
  const { rateLimit } = limiter;
  limiter.rateLimit = (options) => rateLimit({ ...options, skip: () => true });
}

// A service may catch a failed read and answer 200 with less, so the driver says what was read and what failed.
const READS = new Set(["find", "aggregate", "count", "distinct"]);
const watched = new WeakSet();
const seen = new Set();

function watch(client) {
  watched.add(client);
  const collections = new Map();
  client.on("commandStarted", ({ commandName, databaseName, command, requestId }) => {
    const namespace = `${databaseName}.${command[commandName]}`;
    collections.set(requestId, command[commandName]);
    if (!READS.has(commandName) || seen.has(namespace)) return;
    seen.add(namespace);
    report({ read: namespace });
  });
  client.on("commandFailed", ({ commandName, requestId, failure }) => report({ failed: `${commandName} on ${collections.get(requestId)}: ${failure.message}` }));
  client.on("connectionCheckOutFailed", ({ reason }) => report({ failed: `no database connection (${reason})` }));
}

function watchDatabase(fromBuild) {
  const { MongoClient } = fromBuild("mongodb");
  const { db } = MongoClient.prototype;
  MongoClient.prototype.db = function watchedDb(...args) {
    if (!watched.has(this)) watch(this);
    return db.apply(this, args);
  };
}

function reportPort() {
  const { listen } = net.Server.prototype;
  net.Server.prototype.listen = function reportedListen(...args) {
    this.once("listening", () => report({ port: this.address().port }));
    return listen.apply(this, args);
  };
}

function reportWhatRan() {
  const take = watchFunctions(path.dirname(process.argv[1]));
  process.on("message", async (message) => {
    if (message.takeRan === true) report({ ran: await take() });
  });
}

// Node hands -r to worker threads too, such as the logger's, which have nothing to change.
if (isMainThread) {
  // Ahead of the first module of the build, or what loads now reads as never run.
  if (process.env.VERIFY_WHAT_RAN === "on") reportWhatRan();
  const fromBuild = createRequire(process.argv[1]);
  stopClock(fromBuild);
  liftRateLimit(fromBuild);
  watchDatabase(fromBuild);
  reportPort();
  // The run that started this server is gone.
  process.on("disconnect", () => process.exit(1));
}
