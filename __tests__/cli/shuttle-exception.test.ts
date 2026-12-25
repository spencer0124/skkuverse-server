import type { NestExpressApplication } from "@nestjs/platform-express";
import type { Collection, Db as Database, Document } from "mongodb";
import request from "supertest";
import { Clock } from "../../src/infra/clock";
import { confirming, makeCheckout, next, type Checkout, type Ran } from "../helpers/cli/checkout";
import { type Doc, type Preview, Shortcut } from "../helpers/cli/shortcut";
import { APP_BOOT_TIMEOUT_MS, assertConfigReaches, MONGOD_START_TIMEOUT_MS, MONGOD_STOP_TIMEOUT_MS, startReplicaSet, type TestMongod } from "../helpers/mongod";
import { appModulesUnder } from "../helpers/nest/app-modules";

type BuildTestApp = typeof import("../helpers/nest/build-test-app")["buildTestApp"];
type BusStopsHelpers = typeof import("../helpers/bus/bus-stops");
type Config = typeof import("../../src/infra/config");
type Db = typeof import("../../src/infra/db");
type RestDaysHelpers = typeof import("../helpers/calendar/rest-days");
type ScheduleContentHelpers = typeof import("../helpers/bus/schedule-content");
type ShuttleFactsHelpers = typeof import("../helpers/bus/shuttle-facts");

interface ServiceDay {
  label: string | null;
  notices: Array<{ style: string; text: string }>;
  runs: Doc[];
}
type ShuttleDays = Record<string, ServiceDay>;

const NOW = new Date("2026-12-21T16:30:00Z");
const DAY = "2026-12-23";
const THING = `shuttle-exception/${DAY}`;
const SLOW_TEST_MS = 60_000;
const SEEDED = { by: "seed@example.com", now: new Date("2026-12-01T00:00:00Z") };
const SNOW: ServiceDay = { label: null, notices: [{ style: "warning", text: "폭설로 오늘은 운행하지 않아요" }], runs: [] };

const run = (time: string, busCount = 1): Doc => ({ time, routeType: "regular", busCount, notes: null, stopTimes: [time, null] });
const REGULAR_RUN = run("13:30");
const EXTRA_RUNS = [run("10:30"), run("11:00", 2), run("11:30", 2), run("12:00", 2), run("12:30"), run("13:00", 2)];
const ASSEMBLY = { style: "info", text: "원활한 연석전체학생총회 참여를 위해 12/23(수) 자→인 셔틀을 11대 운행해요. 탑승 장소는 기존과 같아요." };

const clockAt = (at: Date): string =>
  `--import=data:text/javascript,${encodeURIComponent(`const Real = Date; const ahead = ${at.getTime()} - Real.now(); globalThis.Date = class Date extends Real { constructor(...given) { super(...(given.length === 0 ? [Real.now() + ahead] : given)); } static now() { return Real.now() + ahead; } };`)}`;

let mongod: TestMongod;
let db: Db;
let config: Config;
let checkout: Checkout;
let env: Record<string, string>;
let bus: Database;
let content: Database;
let overrides: Collection;

const cli = (...args: string[]): Promise<Ran> => checkout.run(args, env);
const storedOverrides = (): Promise<Doc[]> => overrides.find({}, { projection: { _id: 0 } }).sort({ serviceId: 1 }).toArray();

const shortcut = (): Shortcut => new Shortcut({ checkout, client: db.getClient(), env, now: NOW });

async function edit(change: (file: ShuttleDays) => void): Promise<{ edited: string; file: ShuttleDays }> {
  let file: ShuttleDays = {};
  const edited = await shortcut().open({
    [THING]: (value) => {
      file = value as ShuttleDays;
      change(file);
    },
  });
  return { edited, file };
}

async function confirm(preview: Ran): Promise<Ran> {
  expect(preview).toMatchObject({ code: 0, err: "" });
  return stored(confirming(preview));
}

async function stored(words: string[]): Promise<Ran> {
  const ran = await cli(...words);
  expect(ran).toMatchObject({ code: 0, err: "", out: expect.stringContaining("STORED") });
  return ran;
}

const store = async (change: (file: ShuttleDays) => void): Promise<Ran> => stored(await shortcut().previewed("apply", (await edit(change)).edited));

const stopBoth = (file: ShuttleDays): void => void Object.assign(file, { "campus-inja": SNOW, "campus-jain": SNOW });

function addExtraRuns(file: ShuttleDays): void {
  file["campus-jain"]!.runs.unshift(...EXTRA_RUNS);
  file["campus-jain"]!.notices.push(ASSEMBLY);
}

/** What the app gets for the day, without what the server adds to every run and notice of its own. */
async function servedDay(serviceId: string): Promise<{ display: string } & ServiceDay> {
  const { buildTestApp } = require("../helpers/nest/build-test-app") as { buildTestApp: BuildTestApp };
  const clock: Clock = { now: () => NOW };
  const app: NestExpressApplication = await buildTestApp({ imports: appModulesUnder("src/scheduling/", "src/bus/"), overrides: [{ provide: Clock, useValue: clock }], role: "api" });
  try {
    const { status, body } = await request(app.getHttpServer()).get(`/bus/schedule/data/${serviceId}/smart`);
    expect(status).toBe(200);
    const { display, label, notices, schedule } = (body.data.days as Doc[]).find(({ date }) => date === DAY)!;
    const said = (notices as Doc[]).filter(({ source }) => source !== "service").map(({ style, text }) => ({ style, text }));
    return { display, label, notices: said, runs: (schedule as Doc[]).map(({ time, routeType, busCount, notes, stopTimes }) => ({ time, routeType, busCount, notes, stopTimes })) };
  } finally {
    await app.close();
  }
}

async function storeCampusWinter(version: number, injaTime: string): Promise<void> {
  const { asTermVersion, shuttleTermVersion } = require("../helpers/bus/shuttle-facts") as ShuttleFactsHelpers;
  const winter = asTermVersion(shuttleTermVersion("shuttle.campus", { year: 2026, kind: "semester2" }), { year: 2026, kind: "winter" }, version);
  for (const service of winter.facts.services) service.timetable = [{ days: [1, 2, 3, 4, 5], runs: [service.id === "campus-jain" ? REGULAR_RUN : run(injaTime)] }];
  await bus.collection("content_terms").insertOne(winter as Document);
}

async function suspend(serviceId: string, window: { from: string; until: string }): Promise<void> {
  await content.collection("datasets").updateOne({ _id: "bus-service-notices" as never }, { $set: { [`data.services.${serviceId}.suspend`]: window }, $inc: { revision: 1 } });
}

beforeAll(async () => {
  mongod = await startReplicaSet();
  db = require("../../src/infra/db") as Db;
  config = require("../../src/infra/config") as Config;
  assertConfigReaches(mongod, config.mongo.url);
  bus = db.getClient().db(config.mongo.dbName);
  content = db.getClient().db(config.content.dbName);
  overrides = bus.collection("bus_overrides");
  await overrides.createIndex({ serviceId: 1, date: 1 }, { unique: true });
  env = {
    MONGO_URL: mongod.uri,
    MONGO_DB_NAME_BUS_CAMPUS: config.mongo.dbName,
    MONGO_CONTENT_DB_NAME: config.content.dbName,
    MONGO_NOTICES_DB_NAME: config.notices.dbName,
    MONGO_BUILDING_DB_NAME: config.building.dbName,
    MONGO_EVENTMAP_DB_NAME: config.eventmap.dbName,
    NODE_OPTIONS: clockAt(NOW),
  };
  checkout = makeCheckout();
}, MONGOD_START_TIMEOUT_MS * 2);

afterAll(async () => {
  try {
    checkout?.remove();
    await db?.closeClient();
  } finally {
    await mongod?.stop();
  }
}, MONGOD_STOP_TIMEOUT_MS);

beforeEach(async () => {
  const { busStopsFixture } = require("../helpers/bus/bus-stops") as BusStopsHelpers;
  const { serviceNoticesFixture } = require("../helpers/bus/schedule-content") as ScheduleContentHelpers;
  const { restDaysFixture } = require("../helpers/calendar/rest-days") as RestDaysHelpers;
  await Promise.all([overrides, bus.collection("content_terms"), content.collection("datasets"), content.collection("data_changes")].map((each) => each.deleteMany({})));
  const datasets = { "bus-service-notices": serviceNoticesFixture(), "skku-rest-days": restDaysFixture(), "bus-stops": busStopsFixture() };
  await content.collection("datasets").insertMany(Object.entries(datasets).map(([name, data]) => ({ _id: name as never, revision: 1, data, updatedAt: SEEDED.now, updatedBy: SEEDED.by })));
  await storeCampusWinter(1, "10:00");
}, APP_BOOT_TIMEOUT_MS);

describe("bin/skkuverse-server: one day of shuttles", () => {
  it(
    "stops both campus shuttles with a notice, and the app gets what the file said",
    async () => {
      const { edited, file } = await edit(stopBoth);
      const preview = await cli("apply", edited);
      const untouched = await storedOverrides();
      await confirm(preview);

      expect(preview.out).toContain('- campus-jain.runs[0]  {"time":"13:30"');
      expect(untouched).toEqual([]);
      expect(await storedOverrides()).toEqual(["campus-inja", "campus-jain"].map((serviceId) => ({ serviceId, date: DAY, type: "noService", label: null, notices: SNOW.notices })));
      expect(await servedDay("campus-inja")).toEqual({ display: "noService", ...file["campus-inja"] });
      expect(await servedDay("campus-jain")).toEqual({ display: "noService", ...file["campus-jain"] });
    },
    SLOW_TEST_MS,
  );

  it(
    "adds ten buses beside the regular run, as on 2026-12-23, and leaves the other shuttles alone",
    async () => {
      const { edited, file } = await edit(addExtraRuns);
      const preview = await cli("apply", edited);
      await confirm(preview);

      expect(preview.out.match(/^ +\+ campus-jain\.runs\[\d\]/gm)).toHaveLength(EXTRA_RUNS.length);
      expect(preview.out).not.toContain("campus-inja");
      expect(await storedOverrides()).toEqual([{ serviceId: "campus-jain", date: DAY, type: "replace", label: null, notices: [ASSEMBLY], entries: [...EXTRA_RUNS, REGULAR_RUN] }]);
      expect(await servedDay("campus-jain")).toEqual({ display: "schedule", ...file["campus-jain"] });
      expect(await servedDay("campus-inja")).toEqual({ display: "schedule", ...file["campus-inja"] });
    },
    SLOW_TEST_MS,
  );

  it(
    "takes the exceptions of the date away, and undo puts them back",
    async () => {
      const usual = await servedDay("campus-jain");
      await store(addExtraRuns);
      const [exceptions, served] = [await storedOverrides(), await servedDay("campus-jain")];

      await stored(await shortcut().previewed("remove", THING));
      const removed = [await storedOverrides(), await servedDay("campus-jain")];
      await stored(await shortcut().previewed("undo", "2"));

      expect(removed).toEqual([[], usual]);
      expect([await storedOverrides(), await servedDay("campus-jain")]).toEqual([exceptions, served]);
    },
    SLOW_TEST_MS,
  );

  it(
    "takes one shuttle's exception away when its file goes back to the usual day, and undo puts it back",
    async () => {
      const { file: usual } = await edit(() => {});
      await store(stopBoth);

      await store((file) => void (file["campus-inja"] = usual["campus-inja"]!));
      const left = await storedOverrides();
      await stored(await shortcut().previewed("undo", "2"));

      expect(left.map(({ serviceId }) => serviceId)).toEqual(["campus-jain"]);
      expect((await storedOverrides()).map(({ serviceId }) => serviceId)).toEqual(["campus-inja", "campus-jain"]);
    },
    SLOW_TEST_MS,
  );

  it("undoes a first exception by deleting it", async () => {
    await store(stopBoth);

    await stored(await shortcut().previewed("undo", "1"));

    expect(await storedOverrides()).toEqual([]);
  });

  it("changes nothing for a file left as it was", async () => {
    const preview = await cli("apply", (await edit(() => {})).edited);

    expect(preview).toMatchObject({ code: 0, out: expect.stringContaining("nothing would change") });
  });

  it("refuses a day without runs that does not say why, and a past or impossible date", async () => {
    const { edited } = await edit((file) => void (file["campus-inja"]!.runs = []));

    const [silent, past, impossible] = await Promise.all([cli("apply", edited), cli("edit", "shuttle-exception/2026-12-21"), cli("edit", "shuttle-exception/2027-02-29")]);

    expect([silent, past, impossible].map(({ code, out }) => [code, out])).toEqual(Array(3).fill([1, ""]));
    expect(silent.err).toContain("campus-inja.notices  must say why");
    expect(past.err).toContain("2026-12-21 is before today 2026-12-22 (KST)");
    expect(impossible.err).toContain("2027-02-29 is not a calendar date");
    expect(await storedOverrides()).toEqual([]);
  });

  it("refuses a file whose shuttle got another timetable since, and stores no exception for it", async () => {
    const { edited } = await edit((file) => void (file["campus-jain"] = SNOW));
    await storeCampusWinter(2, "10:05");

    const refused = await cli("apply", edited);

    expect(refused).toMatchObject({ code: 1, out: "", err: expect.stringMatching(new RegExp(`^REFUSED {2}${THING}`)) });
    expect(next(refused)).toEqual(["edit", THING]);
    expect(await storedOverrides()).toEqual([]);
  });

  it("says a shuttle is suspended, refuses to change it, and still changes the others", async () => {
    await suspend("campus-jain", { from: "2026-12-21", until: "2026-12-31" });
    const opened = await cli("edit", THING);
    const { edited } = await edit(addExtraRuns);

    const refused = await cli("apply", edited);
    await store((file) => void (file["campus-inja"] = SNOW));

    expect(opened.out).toContain("campus-jain: 2026-12-23 is never shown: the service is suspended until it resumes on 2027-01-01");
    expect(refused).toMatchObject({ code: 1, out: "", err: expect.stringContaining("the service is suspended until it resumes on 2027-01-01") });
    expect((await storedOverrides()).map(({ serviceId }) => serviceId)).toEqual(["campus-inja"]);
  });

  it("checks the days ahead only, and warns of an exception that a later suspension hides", async () => {
    await store(addExtraRuns);
    await overrides.insertOne({ serviceId: "campus-inja", date: "2026-10-01", type: "noService", label: null, notices: [], entries: [{ index: 1, wrong: true }] });
    await suspend("campus-jain", { from: "2026-12-21", until: "2026-12-31" });

    const checked = await cli("check", "shuttle-exception");

    expect(checked).toMatchObject({ code: 0, err: "" });
    expect(checked.out).toMatch(/^warning {2}shuttle-exception\/2026-12-23 {2}campus-jain {2}2026-12-23 is never shown/m);
    expect(checked.out).not.toContain("2026-10-01");
  });
});

describe("what a preview tells of the stored days of a date", () => {
  const BREAK = { from: "2026-12-21", until: "2026-12-31" };
  const stopped = (serviceId: string, more: Doc = {}): Doc => ({ serviceId, date: DAY, type: "noService", label: null, notices: SNOW.notices, ...more });
  const running = (serviceId: string, runs: Doc[], more: Doc = {}): Doc => ({ serviceId, date: DAY, type: "replace", label: null, notices: [], entries: runs, ...more });
  const storeDays = (...days: Doc[]): Promise<unknown> => overrides.insertMany(days.map((day) => ({ ...day })));
  const linesOf = ({ things }: Preview): string[] => things.flatMap(({ differences }) => differences.map(({ sign, path }) => `${sign} ${path}`));
  const warningsOf = ({ warnings }: Preview): string => warnings.map(({ path, message }) => `${path} ${message}`).join("\n");

  it("shows a day that riders do not see, because the service is suspended, when a removal deletes it", async () => {
    await storeDays(stopped("campus-inja"), running("campus-jain", [REGULAR_RUN]));
    await suspend("campus-inja", BREAK);

    const one = await cli("remove", THING);
    await suspend("campus-jain", BREAK);
    const both = await cli("remove", THING);

    for (const { out } of [one, both]) {
      expect(out).toMatch(/^ +- campus-inja {2}\{.*폭설/m);
      expect(out).toMatch(/^ +- campus-jain {2}\{.*13:30/m);
      expect(out).toMatch(/^ +in its file, which holds what `edit` shows$/m);
      expect(out).toMatch(/^ +in what is stored, which holds what the server reads$/m);
      expect(out).toContain("\n2 differences in what is stored, 0 in its file. Read them all");
    }
  });

  it("shows it when an undo deletes it", async () => {
    await store(stopBoth);
    await suspend("campus-inja", BREAK);

    const undo = await shortcut().preview("undo", "1");

    expect(linesOf(undo)).toEqual(["- campus-inja", "- campus-jain"]);
  });

  it("shows the day of a service that is gone from the code, and says that no undo brings it back", async () => {
    await storeDays(stopped("campus-retired"), running("campus-jain", [REGULAR_RUN]));
    const { edited } = await edit((file) => void (file["campus-jain"]!.label = "행사"));

    const preview = await shortcut().preview("apply", edited);

    expect(linesOf(preview)).toEqual(["- campus-retired", "~ campus-jain.label"]);
    expect(warningsOf(preview)).toMatch(/undo could not .*campus-retired/);
  });

  it("shows a field of a run that no file holds when the change loses it, and an undo shows it and brings it back", async () => {
    await storeDays(running("campus-jain", [{ ...REGULAR_RUN, eta: "by hand" }], { memo: "ask the office" }));
    const { edited } = await edit((file) => void (file["campus-jain"]!.label = "행사"));
    const before = await storedOverrides();

    const preview = await shortcut().preview("apply", edited);
    await stored(await shortcut().previewed("apply", edited));
    const left = await storedOverrides();
    const undo = await shortcut().preview("undo", "1");
    await stored(await shortcut().previewed("undo", "1"));

    expect(preview.things[0]!.differences).toContainEqual({ sign: "-", path: `stored document campus-jain ${DAY}: entries[0].eta`, before: "by hand" });
    expect(left).toEqual([running("campus-jain", [REGULAR_RUN], { memo: "ask the office", label: "행사" })]);
    expect(undo.things[0]!.differences).toContainEqual({ sign: "+", path: `stored document campus-jain ${DAY}: entries[0].eta`, after: "by hand" });
    expect(await storedOverrides()).toEqual(before);
  });

  it("refuses the code when such a field changed after the preview", async () => {
    await storeDays(running("campus-jain", [{ ...REGULAR_RUN, eta: "by hand" }]));
    const words = await shortcut().previewed("remove", THING);
    await overrides.updateOne({ serviceId: "campus-jain" }, { $set: { "entries.0.eta": "by another hand" } });

    const refused = await cli(...words);

    expect(refused).toMatchObject({ code: 1, out: "", err: expect.stringContaining("no longer fits") });
    expect(await storedOverrides()).toHaveLength(1);
  });

  it("refuses to change a date that holds two documents for one service, of which a file shows one", async () => {
    await overrides.dropIndexes();
    await storeDays(running("campus-jain", [REGULAR_RUN], { label: "one" }), running("campus-jain", [REGULAR_RUN], { label: "two" }));

    const refused = await shortcut().refusal("remove", THING);
    await overrides.deleteMany({});
    await overrides.createIndex({ serviceId: 1, date: 1 }, { unique: true });

    expect(refused).toMatchObject({ problems: [{ thing: THING, message: expect.stringMatching(/2 stored documents .*campus-jain/) }] });
  });

  it("shows what riders see beside what is stored, when the two differ", async () => {
    const preview = await cli("apply", (await edit((file) => void (file["campus-jain"] = SNOW))).edited);

    expect(preview.out).toMatch(/^ +- campus-jain\.runs\[0\] {2}\{"time":"13:30"/m);
    expect(preview.out).toMatch(/^ +\+ campus-jain {2}\{"label":null,"notices":\[/m);
    const [, inStore, inFile] = /^(\d+) differences? in what is stored, (\d+) in its file\. Read them all/m.exec(preview.out) ?? [];
    expect(Number(inFile)).toBeGreaterThan(0);
    expect(Number(inStore) + Number(inFile)).toBe(preview.out.match(/^ +[+~-] /gm)!.length);
  });

  it("puts a day back under a suspension, with a warning, as the removal said it would", async () => {
    await storeDays(stopped("campus-inja"), running("campus-jain", [REGULAR_RUN]));
    for (const serviceId of ["campus-inja", "campus-jain"]) await suspend(serviceId, BREAK);
    const before = await storedOverrides();

    const removal = await shortcut().preview("remove", THING);
    await stored(await shortcut().previewed("remove", THING));
    const undo = await cli("undo", "1");
    await confirm(undo);

    expect(warningsOf(removal)).not.toContain("undo could not");
    expect(undo.out).toMatch(/^warning .*campus-inja {2}2026-12-23 is never shown: the service is suspended/m);
    expect(await storedOverrides()).toEqual(before);
  });

  it.each<[string, Doc, RegExp]>([
    ["a run without its stop times", running("campus-jain", [{ time: "13:30", routeType: "regular", busCount: 1, notes: null }]), /no stop times for a sequence of 2 stops/],
    ["a day without runs that does not say why", stopped("campus-jain", { label: "축제", notices: [], entries: [] }), /must say why/],
    ["a run with a field nobody knows", running("campus-jain", [{ ...REGULAR_RUN, dispatchedBy: "office" }]), /"dispatchedBy" is not a field here/],
  ])("warns before a change that no undo could take back, for %s, and never points back to the refused undo", async (_what, day, reason) => {
    await storeDays(day);

    const removal = await shortcut().preview("remove", THING);
    const removed = await cli(...(await shortcut().previewed("remove", THING)));
    const refused = await cli("undo", "1");

    expect(warningsOf(removal)).toMatch(new RegExp(`undo could not put back .*${reason.source}`));
    expect(warningsOf(removal)).not.toContain("undo brings it back");
    expect(removed.out).toContain("STORED");
    expect(removed.out).not.toMatch(/ undo 1$/m);
    expect(refused).toMatchObject({ code: 1, out: "", err: expect.stringMatching(reason) });
    expect(next(refused)).toEqual(["edit", THING]);
  });

  it("warns about the days that another number of stops makes wrong", async () => {
    await storeDays(running("campus-inja", [REGULAR_RUN, run("14:30")]), stopped("campus-jain"));
    const edited = await shortcut().open({ "shuttle-route/campus-inja": (route) => void route.regular.splice(1, 0, { stopId: "hssc-600th", action: "board", timing: "estimated" }) });

    const preview = await shortcut().preview("apply", edited);

    expect(warningsOf(preview)).toMatch(new RegExp(`^regular ${THING} would no longer fit: 2 stop times for a sequence of 3 stops \\(13:30, 14:30\\)`, "m"));
    expect(warningsOf(preview)).not.toContain("campus-jain");
  });

  it("refuses a service the server does not have, and names those it has", async () => {
    const { edited } = await edit((file) => void (file["campus-injaa"] = {} as ServiceDay));

    const refused = await cli("apply", edited);

    expect(refused).toMatchObject({ code: 1, out: "", err: expect.stringMatching(/campus-injaa {2}"campus-injaa" is not .*campus-inja, campus-jain/) });
  });
});
