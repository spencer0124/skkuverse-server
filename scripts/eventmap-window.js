#!/usr/bin/env node
/**
 * Open, close and inspect a layer set's activation window.
 *
 * Usage:
 *   npm run eventmap -- status [--prod]
 *   npm run eventmap -- open   [--prod] [--minutes <n>]
 *   npm run eventmap -- close  [--prod]
 *
 *   --prod                 act on the production database (default: <name>_dev)
 *   --layer-set-id <id>    default eskara-2026
 *   --minutes <n>          open only. Default 15
 *
 * `open` defaults to a 15-MINUTE window, not an open-ended one. A rehearsal is
 * the common case and a forgotten `enabled: true` is the expensive mistake, so
 * `activeUntil` is a dead man's switch: forget to close it and it closes itself.
 *
 * `--no-expiry` gives up that switch, writing `activeUntil: null` — which the
 * schema calls unbounded and means the map stays up until somebody runs `close`.
 */
const path = require("path");

require("dotenv").config({ path: path.join(__dirname, "..", ".env") });
const { MongoClient } = require("mongodb");

const { resolveDbName } = require("./lib/eventmap-db");

const DEFAULT_LAYER_SET_ID = "eskara-2026";
const DEFAULT_MINUTES = 15;
const COMMANDS = ["status", "open", "close"];

const POSITIVE_INT_RE = /^[1-9][0-9]*$/;

function parseArgs(argv) {
  const args = {
    command: null,
    layerSetId: DEFAULT_LAYER_SET_ID,
    minutes: DEFAULT_MINUTES,
    prod: false,
    noExpiry: false,
    minutesGiven: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (COMMANDS.includes(arg)) {
      if (args.command) throw new Error(`two commands given: ${args.command}, ${arg}`);
      args.command = arg;
    } else if (arg === "--prod") {
      args.prod = true;
    } else if (arg === "--no-expiry") {
      args.noExpiry = true;
    } else if (arg === "--layer-set-id") {
      args.layerSetId = argv[++i];
    } else if (arg === "--minutes") {
      const raw = argv[++i];
      // Plain digits only. Number.isInteger alone is NOT enough: Number("1e2")
      // is 100 and passes it, so `--minutes 1e2` would silently open a window a
      // hundred times longer than it looks.
      if (!POSITIVE_INT_RE.test(String(raw ?? ""))) {
        throw new Error(`--minutes must be a positive whole number of minutes (got "${raw}")`);
      }
      args.minutes = Number(raw);
      args.minutesGiven = true;
    } else {
      throw new Error(`unknown argument: ${arg}`);
    }
  }
  if (!args.command) {
    throw new Error(`expected one of [${COMMANDS.join(", ")}]`);
  }
  if (!args.layerSetId) throw new Error("--layer-set-id needs a value");
  if (args.noExpiry && args.minutesGiven) {
    throw new Error("--no-expiry and --minutes contradict each other — pass one");
  }
  if (args.noExpiry && args.command !== "open") {
    throw new Error(`--no-expiry only applies to open (got "${args.command}")`);
  }
  return args;
}

function isLive(doc, now) {
  if (!doc || doc.enabled !== true) return false;
  if (doc.activeFrom && doc.activeFrom > now) return false;
  if (doc.activeUntil && doc.activeUntil <= now) return false;
  return true;
}

function describe(doc, now) {
  if (!doc) return "  (no activation document)";
  const lines = [
    `  enabled      ${doc.enabled}`,
    `  activeFrom   ${doc.activeFrom ? doc.activeFrom.toISOString() : "null"}`,
    `  activeUntil  ${doc.activeUntil ? doc.activeUntil.toISOString() : "null (open-ended)"}`,
  ];
  const live = isLive(doc, now);
  lines.push(`  → clients see ${live ? "THE EVENT MAP" : "the base campus map"}`);
  if (live && doc.activeUntil) {
    const mins = Math.round((doc.activeUntil - now) / 60000);
    lines.push(`  → closes itself in ~${mins} minute(s)`);
  } else if (live) {
    lines.push("  → NO EXPIRY — stays up until somebody runs close");
  }
  return lines.join("\n");
}

function toOpenedActivation(args, now) {
  const until = args.noExpiry ? null : new Date(now.getTime() + args.minutes * 60 * 1000);
  return { enabled: true, activeFrom: now, activeUntil: until, updatedAt: now };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));

  const mongoUrl = process.env.MONGO_URL;
  if (!mongoUrl) {
    console.error("MONGO_URL not set in .env");
    process.exit(1);
  }

  process.env.NODE_ENV = args.prod ? "production" : "development";
  const dbName = resolveDbName();

  const client = new MongoClient(mongoUrl);
  await client.connect();
  try {
    const activations = client.db(dbName).collection("activations");
    const now = new Date();

    console.log(`database   ${dbName}${args.prod ? "   ← PRODUCTION" : "   (dev — pass --prod for production)"}`);
    console.log(`layerSetId ${args.layerSetId}`);

    const before = await activations.findOne({ _id: args.layerSetId });
    if (!before) {
      console.error(
        `\nNo activation for "${args.layerSetId}". ` +
          "Run `npm run eventmap:import` first — it creates one, disabled.",
      );
      process.exit(1);
    }

    if (args.command === "status") {
      console.log(`\nnow ${now.toISOString()}`);
      console.log(describe(before, now));
      return;
    }

    if (args.command === "close") {
      await activations.updateOne(
        { _id: args.layerSetId },
        { $set: { enabled: false, updatedAt: now } },
      );
      console.log("\nCLOSED.");
    } else {
      const opened = toOpenedActivation(args, now);
      const until = opened.activeUntil;
      await activations.updateOne({ _id: args.layerSetId }, { $set: opened });
      console.log(
        until === null
          ? "\nOPEN with NO EXPIRY. Nothing will take this down but `close`."
          : `\nOPEN for ${args.minutes} minute(s), until ${until.toISOString()}.`,
      );
    }

    console.log(describe(await activations.findOne({ _id: args.layerSetId }), now));
    console.log(
      "\nPropagation is not instant: /map/config turns over within seconds (origin\n" +
        "cache), and /map/overlays/event is cached 60 s at the edge and on devices.\n" +
        "Allow about a minute.",
    );
  } finally {
    await client.close();
  }
}

if (require.main === module) {
  main().catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}

module.exports = { isLive, parseArgs, toOpenedActivation };
