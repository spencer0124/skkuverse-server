// The two programs a comparison runs, both on 127.0.0.1: a throwaway mongod and a comparison server. Each is started
// in its run's folder and recorded there, so a later run can prove it is its own.
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const net = require("node:net");
const path = require("node:path");

const START_TIMEOUT_MS = 90_000;
const COVERAGE_TIMEOUT_MS = 30_000;
const HOST = "127.0.0.1";

const exited = (child) => new Promise((resolve) => (child.exitCode !== null || child.signalCode !== null ? resolve() : child.once("exit", resolve)));

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.on("error", reject);
    server.listen(0, HOST, () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

async function mongodBinary() {
  const { DryMongoBinary } = require("mongodb-memory-server");
  const binary = await DryMongoBinary.locateBinary({});
  if (binary === undefined) throw new Error("there is no mongod binary here: run `npm rebuild mongodb-memory-server`");
  return binary;
}

/** Starts mongod on `dbPath`; `stop` shuts it down, so the files can be copied. */
async function startMongod({ dbPath, run }) {
  const { MongoClient } = require("mongodb");
  const port = await freePort();
  const log = path.join(run.dir, `mongod-${port}.log`);
  const args = ["--dbpath", dbPath, "--port", String(port), "--bind_ip", HOST, "--nounixsocket", "--quiet", "--logpath", log, "--wiredTigerCacheSizeGB", "1"];
  const leash = spawn(process.execPath, [path.join(__dirname, "leash.js"), await mongodBinary(), ...args], { cwd: run.dir, stdio: ["ignore", "ignore", "inherit", "ipc"] });
  run.record(leash.pid);
  leash.on("message", ({ pid }) => run.record(pid));
  const uri = `mongodb://${HOST}:${port}/?directConnection=true`;
  const client = await Promise.race([
    MongoClient.connect(uri, { serverSelectionTimeoutMS: START_TIMEOUT_MS }),
    exited(leash).then(() => Promise.reject(new Error(`mongod stopped while starting: see ${log}`))),
  ]);
  return {
    uri,
    client,
    isRunning: () => leash.exitCode === null,
    async stop() {
      // The shutdown command closes the connection it arrives on, so its own answer is an error.
      await client.db("admin").command({ shutdown: 1 }).catch(() => undefined);
      await client.close();
      await exited(leash);
    },
  };
}

/** What the server reads of its environment, and nothing of the caller's: no hosted database, key or webhook. */
function serverEnv({ mongoUri, dbNames, at }) {
  return {
    NODE_ENV: "development",
    ROLE: "api",
    PERIMETER_MODE: "local-dev",
    HOST,
    PORT: "0",
    TZ: "Asia/Seoul",
    CACHE: "on",
    PUSH_DELIVERY: "suppressed",
    LOG_LEVEL: "warn",
    MONGO_URL: `${mongoUri}&monitorCommands=true`,
    ...dbNames,
    NAVER_MAP_STYLE_ID: "verify",
    NOTICES_SERVICE_START_DATE: "2026-03-01",
    FCM_FUNCTION_URL: "http://127.0.0.1:9/",
    FCM_API_KEY: "verify",
    INTERNAL_DISPATCH_TOKEN: "verify",
    SUBWAY_ACCURACY_TOKEN: "verify",
    VERIFY_NOW: at,
  };
}

const tail = (file) => fs.readFileSync(file, "utf8").trimEnd().split("\n").slice(-15).join("\n");

function takeCoverage(child) {
  let timer;
  const taken = new Promise((resolve) => {
    timer = setTimeout(resolve, COVERAGE_TIMEOUT_MS);
    child.on("message", (message) => message.coverageTaken && resolve());
    child.send({ takeCoverage: true }, (err) => err && resolve());
  });
  return Promise.race([taken, exited(child)]).finally(() => clearTimeout(timer));
}

/**
 * Starts the build's server with its clock at `at`. It reports the port, the collections it read and what failed.
 * With `coverageDir`, `stop` leaves there what V8 saw it run.
 */
function startServer({ build, mongoUri, dbNames, at, run, coverageDir }) {
  const log = path.join(run.dir, "server.log");
  const out = fs.openSync(log, "w");
  const child = spawn(process.execPath, ["-r", path.join(__dirname, "preload.js"), path.join(build, "dist/src/main.js")], {
    cwd: run.dir,
    env: { ...serverEnv({ mongoUri, dbNames, at }), ...(coverageDir !== undefined && { NODE_V8_COVERAGE: coverageDir }) },
    stdio: ["ignore", out, out, "ipc"],
  });
  fs.closeSync(out);
  run.record(child.pid);
  const reads = new Set();
  const failures = new Set();
  const stop = async () => {
    if (coverageDir !== undefined) await takeCoverage(child);
    child.kill("SIGKILL");
    await exited(child);
  };
  return new Promise((resolve, reject) => {
    const refuse = (why) => {
      clearTimeout(timer);
      reject(new Error(`${why}. Its last lines:\n${tail(log)}`));
    };
    const timer = setTimeout(() => {
      refuse(`the server did not listen within ${START_TIMEOUT_MS / 1000} s`);
      child.kill("SIGKILL");
    }, START_TIMEOUT_MS);
    child.once("exit", () => refuse("the server stopped while starting"));
    child.on("message", (message) => {
      if (message.read !== undefined) reads.add(message.read);
      if (message.failed !== undefined) failures.add(message.failed);
      if (message.port === undefined) return;
      clearTimeout(timer);
      resolve({ baseUrl: `http://${HOST}:${message.port}`, reads, failures, stop });
    });
  });
}

module.exports = { startMongod, startServer, serverEnv };
