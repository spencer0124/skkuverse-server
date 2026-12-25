import type { Document } from "mongodb";
import { asTermVersion, campusTermVersions, commuteTermVersions, shuttleTermVersion } from "../../__tests__/helpers/bus/shuttle-facts";
import type { BusOverrideDoc } from "../../src/bus/schedule/bus-schedule.document";
import { SERVICE_CONFIG } from "../../src/bus/bus.constants";
import { unknownKeys } from "./fields";
import type { Change, CollectionKind, Json, JsonObject, World } from "./kind";
import shuttleException from "./shuttle-exception";

type ServiceDay = { label: string | null; notices: Array<{ style: string; text: string }>; runs: Array<Record<string, Json>> };
type Exceptions = Record<string, ServiceDay>;

const kind = shuttleException as unknown as Required<CollectionKind<Exceptions, BusOverrideDoc>>;

const NOW = new Date("2026-12-21T16:30:00Z");
const EXTRA_RUNS_DAY = "2026-12-23";
const WINTER = { year: 2026, kind: "winter" } as const;
const REASON = { style: "info", text: "눈이 많이 와서 오늘은 운행하지 않아요" };
const CLOSED: ServiceDay = { label: null, notices: [REASON], runs: [] };
const REGULAR_RUN = { time: "13:30", routeType: "regular", busCount: 1, notes: null, stopTimes: ["13:30", null] };
const SEQUENCE = [{ stopId: "a", timing: "scheduled" }, { stopId: "b", timing: "estimated" }];
const NO_SERVICE_DAY: ServiceDay = { label: null, notices: [], runs: [] };

const extra = (time: string, busCount = 1) => ({ time, routeType: "regular", busCount, notes: null, stopTimes: [time, null] });
const RECORDED: BusOverrideDoc = {
  serviceId: "campus-jain",
  date: EXTRA_RUNS_DAY,
  type: "replace",
  label: null,
  notices: [{ style: "info", text: "원활한 연석전체학생총회 참여를 위해 12/23(수) 자→인 셔틀을 11대 운행해요. 탑승 장소는 기존과 같아요." }],
  entries: [extra("10:30"), extra("11:00", 2), extra("11:30", 2), extra("12:00", 2), extra("12:30"), extra("13:00", 2), REGULAR_RUN],
};

function campusWinter(version = 1): Document {
  const winter = asTermVersion(shuttleTermVersion("shuttle.campus", { year: 2026, kind: "semester2" }), WINTER, version);
  for (const service of winter.facts.services) service.timetable = [{ days: [1, 2, 3, 4, 5], runs: [service.id === "campus-jain" ? REGULAR_RUN : extra("10:00")] }];
  return winter;
}

interface Stored {
  overrides?: BusOverrideDoc[];
  terms?: Document[];
  suspend?: Record<string, { from: string; until: string }>;
  restDays?: Record<string, string>;
}

function worldOf({ overrides = [], terms = [...campusTermVersions(), campusWinter(), ...commuteTermVersions("jeongja")], suspend = {}, restDays = {} }: Stored = {}): World {
  const collections: Record<string, Document[]> = { bus_overrides: overrides, content_terms: terms };
  const values: Record<string, Json> = Object.fromEntries([
    ...Object.keys(SERVICE_CONFIG).map((id) => [`shuttle-notice/${id}`, { notices: [{ style: "ai", text: "도착 시간은 실시간 교통 상황을 반영해요" }], suspend: suspend[id] ?? null }]),
    ...Object.entries(restDays).map(([date, title]) => [`rest-day/${date}`, title]),
    ["shuttle-route/campus-jain", { regular: SEQUENCE }],
    ["shuttle-route/campus-inja", { regular: SEQUENCE, hakbu: SEQUENCE }],
  ]);
  return {
    target: "production",
    now: NOW,
    value: (address) => Promise.resolve(values[address] ?? null),
    names: () => Promise.resolve([]),
    documents: <D extends Document>({ collection }: { collection: string }, filter: Document) =>
      Promise.resolve((collections[collection] ?? []).filter((each) => filter.date === undefined || each.date === filter.date) as unknown as D[]),
    fetch: () => Promise.reject(new Error("no network")),
  };
}

const valueOf = (overrides: BusOverrideDoc[], date: string): Exceptions | null => (overrides.length === 0 ? null : kind.documents.toValue(overrides, date));

async function fileOf(date: string, stored: Stored = {}): Promise<Exceptions> {
  return kind.toFile(valueOf(stored.overrides ?? [], date), date, worldOf(stored));
}

async function applied(date: string, change: (file: Exceptions) => void, stored: Stored = {}): Promise<Change<Exceptions>> {
  const file = await fileOf(date, stored);
  change(file);
  return { name: date, before: valueOf(stored.overrides ?? [], date), after: await kind.toStored(file, date, worldOf(stored)) };
}

const problemsOf = async (change: Change<Exceptions>, stored: Stored = {}) => (await kind.problems(change, worldOf(stored))).map(({ path, message }) => `${path.join(".")}: ${message}`);

describe("the file of a shuttle-exception", () => {
  it("holds every service with the runs it has that day, and none of what the server adds", async () => {
    const file = await fileOf(EXTRA_RUNS_DAY);

    expect(Object.keys(file)).toEqual(Object.keys(SERVICE_CONFIG));
    expect(file["campus-jain"]).toEqual({ label: null, notices: [], runs: [REGULAR_RUN] });
  });

  it("holds the runs of the newest published version, whatever order they are stored in", async () => {
    const newer = campusWinter(2);
    newer.facts.services[0].timetable[0].runs = [extra("10:05")];

    const file = await fileOf(EXTRA_RUNS_DAY, { terms: [campusWinter(1), newer] });

    expect(file["campus-inja"]!.runs).toEqual([extra("10:05")]);
  });

  it("holds a stored exception in place of the timetable's day", async () => {
    const file = await fileOf(EXTRA_RUNS_DAY, { overrides: [RECORDED] });

    expect(file["campus-jain"]).toEqual({ label: null, notices: RECORDED.notices, runs: RECORDED.entries });
    expect(file["campus-inja"]!.runs).toEqual([extra("10:00")]);
  });

  it.each([
    ["a rest day", "2026-12-25", { restDays: { "12-25": "성탄절 휴무" } }, "campus-inja", "성탄절 휴무", /^campus-inja, campus-jain, .*: a rest day \(성탄절 휴무\), no run$/],
    ["a term the school has not posted", "2026-12-23", { terms: campusTermVersions() }, "campus-inja", null, /^campus-inja, campus-jain: the school has not posted this term's timetable, so no run is known$/],
    ["a service that ended", "2026-12-23", {}, "commute-jeongja", null, /^commute-jeongja: ended, no run$/],
    ["a day of the week without runs", "2026-12-26", {}, "campus-inja", null, /^campus-inja, campus-jain, .*: no run on this day$/],
    [
      "a suspension",
      "2026-12-23",
      { suspend: { "campus-inja": { from: "2026-12-22", until: "2026-12-31" } } },
      "campus-inja",
      null,
      /^campus-inja: 2026-12-23 is never shown: the service is suspended until it resumes on 2027-01-01$/,
    ],
  ] as Array<[string, string, Stored, string, string | null, RegExp]>)("has no runs on %s, and edit says why", async (_name, date, stored, serviceId, label, remark) => {
    const file = await fileOf(date, stored);
    const remarks = await kind.remarks(null, date, worldOf(stored));

    expect(file[serviceId]).toEqual({ ...NO_SERVICE_DAY, label });
    expect(remarks.filter(({ message }) => remark.test(message))).toHaveLength(1);
  });

  it("leaves out the runs of a service that has not started, which riders see as a timetable to come", async () => {
    const stored = { terms: commuteTermVersions("jeongja", { nextStartsOn: "2027-03-02" }) };

    const file = await fileOf("2026-12-23", stored);
    const remarks = await kind.remarks(null, "2026-12-23", worldOf(stored));

    expect(file["commute-jeongja"]).toEqual(NO_SERVICE_DAY);
    expect(remarks.find(({ message }) => message.startsWith("commute-jeongja"))?.message).toMatch(/^commute-jeongja: not started yet, so it has no run on this day: .*3.*2/);
  });

  it("says nothing of a day that runs by its timetable, and tells an exception from it", async () => {
    const remarks = await kind.remarks(valueOf([RECORDED], EXTRA_RUNS_DAY), EXTRA_RUNS_DAY, worldOf({ overrides: [RECORDED] }));

    expect(remarks.filter(({ message }) => message.includes("campus-"))).toEqual([{ path: [], message: "campus-jain: an exception is stored already: the file holds it, not the timetable" }]);
  });

  it("is refused while a published timetable cannot be read", async () => {
    const [unreadable] = campusTermVersions();

    await expect(fileOf(EXTRA_RUNS_DAY, { terms: [{ ...unreadable, version: "1" }] })).rejects.toThrow("the published timetable of campus-inja cannot be read");
  });
});

describe("what is stored of a shuttle-exception", () => {
  it("is nothing for a file left as it was", async () => {
    const { after } = await applied(EXTRA_RUNS_DAY, () => {});

    expect(after).toBeNull();
  });

  it("is the recorded document of 2026-12-23 for ten more buses beside the regular run", async () => {
    const change = await applied(EXTRA_RUNS_DAY, (file) => {
      file["campus-jain"]!.runs.unshift(extra("10:30"), extra("11:00", 2), extra("11:30", 2), extra("12:00", 2), extra("12:30"), extra("13:00", 2));
      file["campus-jain"]!.notices = RECORDED.notices;
    });

    expect(kind.documents.toDocuments(change.after!, EXTRA_RUNS_DAY, NOW)).toEqual([RECORDED]);
    expect(await problemsOf(change)).toEqual([]);
  });

  it("is one noService document for each service that stops", async () => {
    const change = await applied(EXTRA_RUNS_DAY, (file) => Object.assign(file, { "campus-inja": CLOSED, "campus-jain": CLOSED }));

    expect(kind.documents.toDocuments(change.after!, EXTRA_RUNS_DAY, NOW)).toEqual(
      ["campus-inja", "campus-jain"].map((serviceId) => ({ serviceId, date: EXTRA_RUNS_DAY, type: "noService", label: null, notices: [REASON] })),
    );
    expect(await problemsOf(change)).toEqual([]);
  });

  it.each([
    ["keeps the other service's exception when one goes back to its timetable", { "campus-jain": { label: null, notices: [], runs: [REGULAR_RUN] } }, ["campus-inja"]],
    ["is nothing once every service is back", { "campus-jain": { label: null, notices: [], runs: [REGULAR_RUN] }, "campus-inja": { label: null, notices: [], runs: [extra("10:00")] } }, []],
  ])("%s", async (_name, change, services) => {
    const overrides: BusOverrideDoc[] = [{ serviceId: "campus-inja", date: EXTRA_RUNS_DAY, type: "noService", label: null, notices: [REASON] }, RECORDED];

    const { after } = await applied(EXTRA_RUNS_DAY, (file) => Object.assign(file, change), { overrides });

    expect(Object.keys(after ?? {})).toEqual(services);
  });

  it("keeps an exception that a suspension hides, with a warning, when another service changes", async () => {
    const stored: Stored = { overrides: [RECORDED], suspend: { "campus-jain": { from: "2026-12-22", until: "2026-12-31" } } };

    const change = await applied(EXTRA_RUNS_DAY, (file) => Object.assign(file, { "campus-inja": CLOSED }), stored);
    const warnings = await kind.warnings(change.after!, EXTRA_RUNS_DAY, worldOf(stored));

    expect(change.after).toMatchObject({ "campus-inja": CLOSED, "campus-jain": { runs: RECORDED.entries } });
    expect(await problemsOf(change, stored)).toEqual([]);
    expect(warnings).toEqual([{ path: ["campus-jain"], message: "2026-12-23 is never shown: the service is suspended until it resumes on 2027-01-01" }]);
  });

  it("refuses a file that leaves a service out, which could mean either that its exception goes or that it stays", async () => {
    const leaveOut = applied(EXTRA_RUNS_DAY, (file) => void delete file["campus-jain"], { overrides: [RECORDED] });

    await expect(leaveOut).rejects.toMatchObject({ details: { answer: "refused", problems: [{ path: "campus-jain" }] } });
  });

  it("passes on a service it does not know, for the fields to refuse", async () => {
    const { after } = await applied(EXTRA_RUNS_DAY, (file) => Object.assign(file, { "campus-jian": CLOSED }));

    expect(after).toEqual({ "campus-jian": CLOSED });
    expect(kind.fields.safeParse(after).success).toBe(false);
  });

  it("reads an older document the way the server does", () => {
    const older = { ...RECORDED, entries: [{ index: 1, ...REGULAR_RUN }] } as BusOverrideDoc;

    expect(kind.documents.toValue([older], EXTRA_RUNS_DAY)["campus-jain"]!.runs).toEqual([REGULAR_RUN]);
  });
});

describe("what a shuttle-exception refuses", () => {
  const SUSPENDED: Stored = { suspend: { "campus-jain": { from: "2026-12-23", until: "2026-12-23" } } };
  const runs = (...added: ServiceDay["runs"]) => (file: Exceptions) => file["campus-jain"]!.runs.push(...added);

  it.each([
    ["a day without runs that does not say why", (file: Exceptions) => (file["campus-jain"]!.runs = []), {}, ["campus-jain.notices: must say why: the app skips a closed day with no notice"]],
    ["a rest day that loses its name", (file: Exceptions) => (file["campus-jain"]!.label = null), { restDays: { "2026-12-23": "휴무" } }, ["campus-jain.notices: must say why: the app skips a closed day with no notice"]],
    ["a time for each stop but one", runs({ ...extra("14:00"), stopTimes: ["14:00", null, null] }), {}, ["campus-jain.runs.1.stopTimes: 3 stop times for a sequence of 2 stops"]],
    ["runs out of order", runs(extra("09:00")), {}, ["campus-jain.runs.1.time: must be in time order: it follows 13:30"]],
  ] as Array<[string, (file: Exceptions) => unknown, Stored, string[]]>)("is %s", async (_name, change, stored, expected) => {
    expect(await problemsOf(await applied(EXTRA_RUNS_DAY, change, stored), stored)).toEqual(expected);
  });

  it("is any change an edit makes to a suspended service, while an undo only warns of it", async () => {
    const change = await applied(EXTRA_RUNS_DAY, runs(extra("14:00")), SUSPENDED);
    const hidden = { path: ["campus-jain"], message: "2026-12-23 is never shown: the service is suspended until it resumes on 2026-12-24" };

    expect(await kind.editProblems(change, worldOf(SUSPENDED))).toEqual([hidden]);
    expect(await problemsOf(change, SUSPENDED)).toEqual([]);
    expect(await kind.warnings(change.after!, EXTRA_RUNS_DAY, worldOf(SUSPENDED))).toEqual([hidden]);
  });

  it("is the same whoever stores it, but a removal always goes through, and so does a day that is over by now", async () => {
    const silent = { "campus-jain": NO_SERVICE_DAY };
    const past = "2026-12-01";

    expect(await problemsOf({ name: EXTRA_RUNS_DAY, before: null, after: silent })).toEqual(["campus-jain.notices: must say why: the app skips a closed day with no notice"]);
    expect(await problemsOf({ name: EXTRA_RUNS_DAY, before: silent, after: null })).toEqual([]);
    expect(await problemsOf({ name: past, before: null, after: { "campus-jain": CLOSED } })).toEqual([]);
  });

  it.each([
    ["2026-12-21", "2026-12-21 is before today 2026-12-22 (KST)"],
    ["2026-12-22", null],
    ["2027-02-29", "2027-02-29 is not a calendar date, YYYY-MM-DD"],
    ["tomorrow", "tomorrow is not a calendar date, YYYY-MM-DD"],
  ])("is closed for %s: %s", (date, reason) => {
    expect(kind.closed(date, NOW)).toBe(reason);
  });

  it("is a key or a service it does not know", () => {
    const misspelt: JsonObject = { "campus-jain": { ...CLOSED, notice: "x", runs: [{ ...REGULAR_RUN, stoptimes: [] }] } };

    expect(unknownKeys(kind.fields, misspelt).map(({ path }) => path.join(".")).sort()).toEqual(["campus-jain.notice", "campus-jain.runs.0.stoptimes"]);
    expect(kind.fields.safeParse({ "campus-jain": CLOSED }).success).toBe(true);
  });
});

describe("the warnings of a stored shuttle-exception", () => {
  it("name stop times that no longer match the stops of the service", async () => {
    const stored = valueOf([{ ...RECORDED, entries: [{ ...REGULAR_RUN, stopTimes: ["13:30", null, null] }] } as BusOverrideDoc], EXTRA_RUNS_DAY)!;

    expect(await kind.warnings(stored, EXTRA_RUNS_DAY, worldOf())).toEqual([{ path: ["campus-jain", "runs", 0, "stopTimes"], message: "3 stop times for a sequence of 2 stops" }]);
  });

  it("are none for a day that is shown as it is stored, whose label counts its runs", async () => {
    const stored = valueOf([RECORDED, { serviceId: "campus-inja", date: EXTRA_RUNS_DAY, type: "noService", notices: [REASON] }], EXTRA_RUNS_DAY)!;

    expect(await kind.warnings(stored, EXTRA_RUNS_DAY, worldOf())).toEqual([]);
    expect(kind.label(stored, EXTRA_RUNS_DAY)).toBe("campus-jain: 7 runs, campus-inja: no service");
  });
});
