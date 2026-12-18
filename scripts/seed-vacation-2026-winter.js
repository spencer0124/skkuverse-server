#!/usr/bin/env node
/**
 * Interim winter-vacation runs for the campus shuttles, 2026-12-21 to 2027-02-26.
 *
 * The school has not published this winter's timetable, so until the shuttle
 * timetables come from published data the 인자셔틀 and 자인셔틀 show last
 * winter's runs: one 인자셔틀 run at 10:00 and one 자인셔틀 run at 13:30 on every
 * weekday. A replace override serves its own runs for the whole day, so the
 * semester timetable (and its Friday hakbu runs) does not show on these dates.
 *
 * Public holidays and school rest days are skipped. An override beats both
 * (toDay in src/bus/schedule/bus-schedule.rules.ts), so one
 * written on a holiday would serve runs on a day the shuttle is closed. The
 * skipped dates come from what the server reads for them: the target's
 * public_holidays, academic_calendars and skku-rest-days dataset. A year with
 * no public_holidays document stops the run; the server would answer it from
 * rules, and this script does not.
 *
 * Each entry has the shape of scripts/data/campus-schedule.json, stopTimes
 * included, so arrival estimates and the week view treat it like a timetable
 * run. The run checks every entry against the target's stored bus-stops
 * sequences first (stopTimesMismatches in scripts/lib/campus-schedule-file.js).
 *
 * Usage:
 *   node scripts/seed-vacation-2026-winter.js --dry-run   # print, write nothing
 *   node scripts/seed-vacation-2026-winter.js             # write to the _dev databases
 *   node scripts/seed-vacation-2026-winter.js --prod      # write to the production databases
 *
 * Flags follow scripts/set-campus-schedule.js (--prod, never NODE_ENV).
 * Idempotent: replaceOne upserts on the unique {serviceId, date} index. It
 * refuses, writing nothing, when a date of the range already holds an override
 * whose content differs from what this run would write. A past date is never
 * read again, so nothing needs undoing afterwards; delete the rest when the
 * published timetable takes over.
 *
 * NOTE: every process reloads a cached week a minute after it read it
 * (WEEK_CACHE_TTL_MS), so the write is served within a minute; no restart.
 */
const path = require("node:path");
const { isDeepStrictEqual } = require("node:util");

require("dotenv").config({ path: path.join(__dirname, "..", ".env") });
const { MongoClient } = require("mongodb");
const { assertValidOverrides } = require("./lib/bus-overrides-validator");
const { stopTimesMismatches } = require("./lib/campus-schedule-file");

const FROM = "2026-12-21";
const TO = "2027-02-26";
const RUNS = [
  { serviceId: "campus-inja", time: "10:00" },
  { serviceId: "campus-jain", time: "13:30" },
];
const SERVICE_IDS = RUNS.map((run) => run.serviceId);
const LABEL = "방학";
const NOTICE = {
  style: "info",
  text: "학교가 이번 방학 시간표를 아직 올리지 않아 지난 방학 시간표로 보여드려요",
};
const ACADEMIC_YEAR_FIRST_DAY = "03-01";

function parseArgs(argv) {
  const args = { prod: false, dryRun: false };
  for (const arg of argv) {
    if (arg === "--prod") {
      args.prod = true;
    } else if (arg === "--dry-run") {
      args.dryRun = true;
    } else {
      throw new Error(`unknown argument: ${arg}`);
    }
  }
  return args;
}

/** Same suffixing as set-campus-schedule.js resolveDbName, for the .env name `variable`. */
function resolveDbName(variable, isProd) {
  const base = process.env[variable];
  if (!base) {
    throw new Error(`${variable} not set in .env`);
  }
  return isProd ? base : `${base}_dev`;
}

function weekdaysBetween(from, to) {
  const dates = [];
  const last = new Date(`${to}T00:00:00Z`);
  for (const day = new Date(`${from}T00:00:00Z`); day <= last; day.setUTCDate(day.getUTCDate() + 1)) {
    const isoWeekday = day.getUTCDay();
    if (isoWeekday >= 1 && isoWeekday <= 5) {
      dates.push(day.toISOString().slice(0, 10));
    }
  }
  return dates;
}

/** Mirrors toAcademicYear in src/calendar/calendar.rules.ts. */
function academicYearOf(date) {
  const year = Number(date.slice(0, 4));
  return date.slice(5) >= ACADEMIC_YEAR_FIRST_DAY ? year : year - 1;
}

/**
 * The dates of `dates` the server treats as a public holiday or a school rest
 * day, each with why: the answer of CalendarService.dayOf over the same three
 * sources. Throws when a source the server needs is missing.
 */
async function readClosedDays(client, names, dates) {
  const years = [...new Set(dates.map((date) => Number(date.slice(0, 4))))];
  const holidayYears = await client.db(names.bus).collection("public_holidays").find({ _id: { $in: years } }).toArray();
  const missingYears = years.filter((year) => !holidayYears.some((doc) => doc._id === year));
  if (missingYears.length > 0) {
    throw new Error(`${names.bus}.public_holidays has no document for ${missingYears.join(", ")}; the server would answer those years from rules, so this run stops`);
  }

  const academicYears = [...new Set(dates.map(academicYearOf))];
  const academicDocs = await client.db(names.notices).collection("academic_calendars").find({ year: { $in: academicYears } }).toArray();
  console.log(`calendars  public_holidays ${years.join(", ")}; academic_calendars ${academicDocs.map((doc) => doc.year).join(", ") || "none stored"}`);

  const restDays = await client.db(names.content).collection("datasets").findOne({ _id: "skku-rest-days" }, { projection: { revision: 1, data: 1 } });
  if (restDays === null) {
    throw new Error(`${names.content}.datasets has no skku-rest-days; the server cannot read its rest days, so this run stops`);
  }
  console.log(`rest days  ${names.content} skku-rest-days revision ${restDays.revision}`);

  const closed = new Map();
  for (const date of dates) {
    const reasons = [];
    const holiday = holidayYears.find((doc) => doc._id === Number(date.slice(0, 4)))?.holidays.find((row) => row.date === date);
    if (holiday) reasons.push(`${holiday.name} (public_holidays)`);
    const datasetLabel = restDays.data[date] ?? restDays.data[date.slice(5)];
    if (datasetLabel !== undefined) reasons.push(`${datasetLabel} (skku-rest-days)`);
    const crawledRow = academicDocs.find((doc) => doc.year === academicYearOf(date))?.restDays.find((row) => row.date === date);
    if (crawledRow) reasons.push(`${crawledRow.title} (academic_calendars)`);
    if (reasons.length > 0) closed.set(date, reasons.join("; "));
  }
  return closed;
}

function buildDocuments(dates) {
  return dates.flatMap((date) =>
    RUNS.map(({ serviceId, time }) => ({
      serviceId,
      date,
      type: "replace",
      label: LABEL,
      notices: [NOTICE],
      entries: [{ time, routeType: "regular", busCount: 1, notes: null, stopTimes: [time, null] }],
    })),
  );
}

const keyOf = (doc) => `${doc.serviceId}/${doc.date}`;

/** The stored documents of the range, and those that differ from `wanted`, including ones it would not write. */
async function findConflicts(col, wanted) {
  const stored = await col.find({ serviceId: { $in: SERVICE_IDS }, date: { $gte: FROM, $lte: TO } }).toArray();
  const wantedByKey = new Map(wanted.map((doc) => [keyOf(doc), doc]));
  const conflicts = stored.filter(({ _id, ...doc }) => !isDeepStrictEqual(doc, wantedByKey.get(keyOf(doc))));
  return { stored, conflicts };
}

async function stopTimesRefusal(client, contentDbName, docs) {
  const stored = await client.db(contentDbName).collection("datasets").findOne({ _id: "bus-stops" }, { projection: { revision: 1, "data.sequences": 1 } });
  if (stored?.data?.sequences === undefined) {
    return [`${contentDbName}.datasets holds no bus-stops sequences, so the stop times cannot be checked`];
  }
  console.log(`stops      ${contentDbName} bus-stops revision ${stored.revision}`);
  const asPatterns = docs.map(({ serviceId, date, entries }) => ({ serviceId, patternId: date, entries }));
  return stopTimesMismatches(asPatterns, stored.data.sequences).map((mismatch) => mismatch.message);
}

function refuse(lines) {
  lines.forEach((line) => console.error(`REFUSED   ${line}`));
  console.error("nothing written.");
  process.exitCode = 1;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const names = {
    bus: resolveDbName("MONGO_DB_NAME_BUS_CAMPUS", args.prod),
    notices: resolveDbName("MONGO_NOTICES_DB_NAME", args.prod),
    content: resolveDbName("MONGO_CONTENT_DB_NAME", args.prod),
  };
  if (!process.env.MONGO_URL) {
    throw new Error("MONGO_URL not set in .env");
  }

  console.log(`database   ${names.bus}${args.prod ? "   <- PRODUCTION" : "   (dev — pass --prod for production)"}`);
  console.log(`range      ${FROM} .. ${TO}`);

  const client = new MongoClient(process.env.MONGO_URL);
  await client.connect();
  try {
    const weekdays = weekdaysBetween(FROM, TO);
    const closed = await readClosedDays(client, names, weekdays);
    const dates = weekdays.filter((date) => !closed.has(date));
    [...closed].forEach(([date, why]) => console.log(`skipped    ${date}  ${why}`));
    console.log(`dates      ${weekdays.length} weekdays, ${closed.size} skipped, ${dates.length} written`);

    const docs = buildDocuments(dates);
    assertValidOverrides(docs);
    const stopTimeProblems = await stopTimesRefusal(client, names.content, docs);
    if (stopTimeProblems.length > 0) {
      return refuse(stopTimeProblems);
    }

    const col = client.db(names.bus).collection("bus_overrides");
    const { stored, conflicts } = await findConflicts(col, docs);
    if (conflicts.length > 0) {
      return refuse(conflicts.map((doc) => `${doc.date} ${doc.serviceId} already holds a ${doc.type} override that differs`));
    }
    const storedKeys = new Set(stored.map(keyOf));
    const pending = docs.filter((doc) => !storedKeys.has(keyOf(doc)));
    console.log(`documents  ${docs.length} (${dates.length} dates x ${SERVICE_IDS.length} services): ${stored.length} already stored identically, ${pending.length} to write`);
    console.log(`sample     ${JSON.stringify(docs[0])}`);

    if (args.dryRun) {
      console.log("\n--dry-run: nothing written.");
      return;
    }

    if (pending.length > 0) {
      // WHY: insert-only, so an override another writer stored after the conflict check fails the run on the unique { serviceId, date } index instead of being overwritten.
      const res = await col.bulkWrite(pending.map((doc) => ({ insertOne: { document: doc } })));
      console.log(`written    ${res.insertedCount} inserted`);
    }

    const after = await findConflicts(col, docs);
    const present = after.stored.length - after.conflicts.length;
    console.log(`\n${present}/${docs.length} overrides present, ${after.conflicts.length} conflicting.`);
    if (present !== docs.length || after.conflicts.length > 0) {
      process.exitCode = 1;
    }
  } finally {
    await client.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
