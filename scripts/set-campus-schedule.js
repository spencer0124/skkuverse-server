#!/usr/bin/env node
/**
 * Write a committed shuttle timetable file into bus_campus.bus_schedules.
 *
 * Usage:
 *   node scripts/set-campus-schedule.js --dry-run   # print the diff, write nothing
 *   node scripts/set-campus-schedule.js --check     # exit 1 if the DB differs
 *   node scripts/set-campus-schedule.js             # write to bus_campus_dev
 *   node scripts/set-campus-schedule.js --prod      # write to bus_campus
 *
 *   --file <path>   default scripts/data/campus-schedule.json
 *                   (scripts/data/commute-schedule.json for 통학셔틀)
 *   --create        insert patterns the database does not have yet
 */
const fs = require("node:fs");
const path = require("node:path");
const { isDeepStrictEqual } = require("node:util");
const { MongoClient } = require("mongodb");

const {
  buildDocuments,
  diffEntries,
  diffRange,
  findOverlaps,
  parseTimetableFile,
  splitExpired,
  stopTimesMismatches,
} = require("./lib/campus-schedule-file");
const { nodeEnvOf, resolveDbName } = require("./lib/db-name");
const { distLoader } = require("./lib/dist-loader");

const DEFAULT_FILE = path.join(__dirname, "data", "campus-schedule.json");
const COLLECTION = "bus_schedules";
const DATASETS = "datasets";
const BUS_STOPS = "bus-stops";

function parseArgs(argv) {
  const args = { prod: false, dryRun: false, check: false, create: false, file: DEFAULT_FILE };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--prod") {
      args.prod = true;
    } else if (arg === "--create") {
      args.create = true;
    } else if (arg === "--dry-run") {
      args.dryRun = true;
    } else if (arg === "--check") {
      args.check = true;
    } else if (arg === "--file") {
      i += 1;
      if (!argv[i]) {
        throw new Error("--file requires a path");
      }
      args.file = path.resolve(argv[i]);
    } else {
      throw new Error(`unknown argument: ${arg}`);
    }
  }
  return args;
}

async function stopTimesRefusal(client, contentDbName, target, { log, now, load }) {
  const stored = await client.db(contentDbName).collection(DATASETS).findOne({ _id: BUS_STOPS }, { projection: { revision: 1, "data.sequences": 1 } });
  const { served, expired } = splitExpired(target, now, load);
  expired.forEach(({ message }) => log(`skipped    ${message}`));
  const hasStopTimes = served.some((doc) => doc.entries.some((entry) => entry.stopTimes !== undefined));
  if (stored === null) {
    log(`stops      ${contentDbName} has no ${BUS_STOPS}`);
    return hasStopTimes ? [`FAIL: ${BUS_STOPS} is not stored in ${contentDbName}, so the stop times cannot be checked against its sequences; nothing written.`] : [];
  }
  log(`stops      ${contentDbName} ${BUS_STOPS} revision ${stored.revision}`);
  const sequences = stored.data?.sequences;
  if (sequences === null || typeof sequences !== "object") return [`FAIL: ${BUS_STOPS} revision ${stored.revision} in ${contentDbName} holds no sequences; nothing written.`];
  const mismatches = stopTimesMismatches(served, sequences);
  if (mismatches.length === 0) return [];
  return [
    ...mismatches.map((mismatch) => `  MISMATCH ${mismatch.message}`),
    `FAIL: ${mismatches.length} entr${mismatches.length === 1 ? "y does" : "ies do"} not fit the stored ${BUS_STOPS} sequences; nothing written. ` +
      "A sequence-length change pushes bus-stops with --against <this file> first (docs/how-to/edit-bus-stops.md).",
  ];
}

function docKey(doc) {
  return `${doc.serviceId}/${doc.patternId}`;
}

function stripId(doc) {
  const { _id, ...rest } = doc;
  void _id;
  return rest;
}

function formatEntry(entry) {
  const notes = entry.notes === null ? "" : `   notes ${JSON.stringify(entry.notes)}`;
  const stops = entry.stopTimes ? `   stops ${entry.stopTimes.map((t) => t ?? "–").join(" ")}` : "";
  return `${entry.time}  ${entry.routeType.padEnd(7)} x${entry.busCount}${notes}${stops}`;
}

function renderDiff(current, target, routeTypes, create) {
  const lines = [];
  const changed = [];
  const missing = [];

  for (const doc of target) {
    const before = current.get(docKey(doc));
    const heading = `${doc.serviceId} / ${doc.patternId}`;

    if (!before) {
      lines.push(
        `  ${heading}   MISSING in database — ${create ? "will be created" : "pass --create to insert it"} (${doc.entries.length} entries)`,
      );
      missing.push(doc);
      continue;
    }

    const daysSame = isDeepStrictEqual(before.days, doc.days);
    const rangeLines = diffRange(before, doc);
    const entryLines = diffEntries(before.entries, doc.entries, routeTypes);

    if (daysSame && rangeLines.length === 0 && entryLines.length === 0) {
      lines.push(`  ${heading}   unchanged (${doc.entries.length} entries)`);
      continue;
    }

    changed.push(doc);
    lines.push(`  ${heading}`);
    if (!daysSame) {
      lines.push(`    days ${JSON.stringify(before.days)} -> ${JSON.stringify(doc.days)}`);
    }
    for (const line of rangeLines) {
      lines.push(`    ${line}`);
    }
    for (const line of entryLines) {
      if (line.kind === "add") {
        lines.push(`    + ${formatEntry(line.entry)}`);
      } else if (line.kind === "remove") {
        lines.push(`    - ${formatEntry(line.entry)}`);
      } else {
        const before1 = `x${line.before.busCount}`;
        const after1 = `x${line.entry.busCount}`;
        const count = before1 === after1 ? after1 : `${before1} -> ${after1}`;
        const notesBefore = line.before.notes ?? null;
        const notesChanged = notesBefore !== line.entry.notes
          ? `   notes ${JSON.stringify(notesBefore)} -> ${JSON.stringify(line.entry.notes)}`
          : "";
        const stopsBefore = JSON.stringify(line.before.stopTimes ?? null);
        const stopsAfter = JSON.stringify(line.entry.stopTimes ?? null);
        const stopsChanged = stopsBefore !== stopsAfter ? `   stopTimes ${stopsBefore} -> ${stopsAfter}` : "";
        lines.push(`    ~ ${line.entry.time}  ${line.entry.routeType.padEnd(7)} ${count}${notesChanged}${stopsChanged}`);
      }
    }
    lines.push(`      ${before.entries.length} entries -> ${doc.entries.length} entries`);
  }

  return { lines, changed, missing };
}

async function run(argv, deps = {}) {
  const env = deps.env ?? process.env;
  const out = deps.out ?? ((line = "") => console.log(line));
  const err = deps.err ?? ((line = "") => console.error(line));
  const now = deps.now ?? (() => new Date());
  try {
    const args = parseArgs(argv);
    return await apply(args, env, { out, err, now, load: deps.load ?? distLoader() });
  } catch (error) {
    err(error.message);
    return 1;
  }
}

async function apply(args, env, { out, err, now, load }) {
  const dbName = resolveDbName("MONGO_DB_NAME_BUS_CAMPUS", nodeEnvOf(args.prod), env);
  const contentDbName = resolveDbName("MONGO_CONTENT_DB_NAME", nodeEnvOf(args.prod), env);

  const raw = JSON.parse(fs.readFileSync(args.file, "utf8"));
  const timetable = parseTimetableFile(raw);
  const target = buildDocuments(timetable);
  const serviceIds = [...new Set(target.map((d) => d.serviceId))];

  const until = timetable.effectiveUntil ? ` until ${timetable.effectiveUntil}` : " (no end date)";
  out(`database   ${dbName}${args.prod ? "   <- PRODUCTION" : "   (dev — pass --prod for production)"}`);
  out(`file       ${path.relative(process.cwd(), args.file)}`);
  out(`semester   ${timetable.semester}   effective ${timetable.effectiveFrom}${until}`);
  out();

  const client = new MongoClient(env.MONGO_URL);
  await client.connect();

  try {
    const refusal = await stopTimesRefusal(client, contentDbName, target, { log: out, now: now(), load });
    if (refusal.length > 0) {
      out();
      refusal.forEach((line) => err(line));
      return 1;
    }
    out();

    const col = client.db(dbName).collection(COLLECTION);
    const existing = await col.find({ serviceId: { $in: serviceIds } }).toArray();
    const current = new Map(existing.map((doc) => [docKey(doc), doc]));

    const declared = new Set(target.map(docKey));
    const others = existing.filter((doc) => !declared.has(docKey(doc)));
    const overlaps = findOverlaps(target, others);

    const { lines, changed, missing } = renderDiff(current, target, timetable.routeTypes, args.create);
    lines.forEach((line) => out(line));

    for (const other of others) {
      const range = `${other.effectiveFrom ?? "…"}..${other.effectiveUntil ?? "…"}`;
      out(`  ${docKey(other)}   not in this file (days ${JSON.stringify(other.days)}, ${range})`);
    }

    const differ = changed.length + missing.length;
    out();
    out(
      `${target.length} documents: ${changed.length} differ, ${missing.length} missing, ${target.length - differ} match.` +
        (differ > 0 ? "  index is positional and is reassigned on every written document." : ""),
    );

    if (overlaps.length > 0) {
      for (const { target: doc, other } of overlaps) {
        err(
          `  OVERLAP ${docKey(doc)} (${doc.effectiveFrom}..${doc.effectiveUntil ?? "…"}) and ${docKey(other)} ` +
            `(${other.effectiveFrom ?? "…"}..${other.effectiveUntil ?? "…"}) share a weekday and dates`,
        );
      }
      err(`\nFAIL: ${overlaps.length} overlapping pattern pair(s) — nothing written. Resolve before writing.`);
      return 1;
    }

    if (args.check) {
      if (differ > 0) {
        err("\nFAIL: database does not match the committed timetable.");
        return 1;
      }
      out("\nOK — the database matches the committed timetable.");
      return 0;
    }

    if (args.dryRun) {
      out("\n[DRY RUN] No writes performed. Remove --dry-run to apply.");
      return 0;
    }

    if (missing.length > 0 && !args.create) {
      err(`\nFAIL: ${missing.length} document(s) missing — nothing written. Pass --create to insert them.`);
      return 1;
    }

    if (differ === 0) {
      out("\nNothing to do.");
    } else {
      out();
      for (const doc of missing) {
        await col.insertOne({ ...doc });
        out(`  created ${docKey(doc)}`);
      }
      for (const doc of changed) {
        const result = await col.replaceOne(
          { serviceId: doc.serviceId, patternId: doc.patternId },
          doc,
          { upsert: false },
        );
        if (result.matchedCount !== 1) {
          throw new Error(
            `${docKey(doc)}: matched ${result.matchedCount} documents, expected exactly 1 — nothing further written`,
          );
        }
        out(`  wrote ${docKey(doc)}  (modified ${result.modifiedCount})`);
      }
    }

    const after = await col.find({ serviceId: { $in: serviceIds } }).toArray();
    const afterMap = new Map(after.map((doc) => [docKey(doc), stripId(doc)]));

    const drift = target.filter((doc) => !isDeepStrictEqual(afterMap.get(docKey(doc)), doc));
    if (drift.length > 0 || after.length !== target.length + others.length) {
      err(`\nFAIL: read-back mismatch on ${drift.length} document(s).`);
      return 1;
    }

    out(`\nVERIFIED — all ${target.length} documents match the file.`);
    out(
      "The api replicas and the poller's estimate pollers serve this within 1 minute (the schedule cache TTL); " +
        "no restart is needed.",
    );
    return 0;
  } finally {
    await client.close();
  }
}

if (require.main === module) {
  require("dotenv").config({ path: path.join(__dirname, "..", ".env") });
  run(process.argv.slice(2)).then((code) => {
    process.exitCode = code;
  });
}

module.exports = { run };
