import { randomUUID } from "node:crypto";
import { DATABASES } from "../helpers/cli/checkout";
import { confirming, DataCli, type Doc, MEDIA } from "../helpers/cli/data-cli";
import { whileHeldAt } from "../helpers/cli/held-commands";
import { storedJongroRouteDocuments } from "../helpers/bus/bus-registry";

const SEOUL_KEY = `seoul-key-${randomUUID()}`;
const TOPIS = "http://ws.bus.go.kr/api/rest";
const query = (busRouteId: string): string => `serviceKey=${SEOUL_KEY}&busRouteId=${busRouteId}&resultType=json`;

const [route07, route08] = ["jongro07", "jongro08"].map((id) => storedJongroRouteDocuments().find(({ _id }) => _id === id)!) as Doc[] as [Doc, Doc];
const REROUTED = (route07.stations as Doc[]).map(({ topisId, arsId, stationName }, i) =>
  i > 0 && i < 10 && topisId !== route07.turnaroundTopisId ? { topisId: String(100900900 + i), arsId: `0190${i}`, stationName: `새 정류장 ${i}` } : { topisId, arsId, stationName },
);

const answer = (itemList: unknown[] | null) => ({ body: { msgHeader: { headerCd: itemList === null ? "4" : "0" }, msgBody: { itemList } } });
const arrivals = (stations: Doc[]) => answer(stations.map(({ topisId, arsId, stationName }, i) => ({ stId: topisId, staOrd: String(i + 1), stNm: stationName, arsId, firstTm: "20261224060000", lastTm: "20261224233000" })));

const PICTURE_WITH_KEY = `${MEDIA}/{SEOUL_BUS_SERVICE_KEY}.jpg`;

const cli = DataCli.forThisFile({
  settings: { SEOUL_BUS_SERVICE_KEY: SEOUL_KEY },
  outside: {
    [PICTURE_WITH_KEY]: { status: 404, type: "text/plain" },
    [`${TOPIS}/arrive/getArrInfoByRouteAll?${query("100900004")}`]: arrivals(REROUTED),
    [`${TOPIS}/buspos/getBusPosByRtid?${query("100900004")}`]: answer([{ trnstnid: route07.turnaroundTopisId }]),
    [`${TOPIS}/arrive/getArrInfoByRouteAll?${query("100900005")}`]: arrivals(route08.stations as Doc[]),
    [`${TOPIS}/buspos/getBusPosByRtid?${query("100900005")}`]: answer(null),
    [`${TOPIS}/busRouteInfo/getStaionByRoute?${query("100900005")}`]: answer([{ station: route08.turnaroundTopisId, transYn: "Y" }]),
  },
});
const { run, edit, datasetOf } = cli;

const routes = () => cli.client.db(DATABASES.MONGO_DB_NAME_BUS_CAMPUS).collection<Doc & { _id: string }>("jongro_routes");
const editNameIn = (out: string): string => / apply (\S+)$/m.exec(out)![1]!;

afterEach(async () => {
  for (const route of [route07, route08]) await routes().replaceOne({ _id: String(route._id) }, { ...route }, { upsert: true });
});

describe("bin/skkuverse-server: a Jongro stop list the server holds back", () => {
  it("is in the file already, is stored as TOPIS lists it, and never prints the key", async () => {
    const opened = await run("edit", "jongro-stop-list/jongro07");
    const preview = await run("apply", editNameIn(opened.out));
    const untouched = await routes().findOne({ _id: "jongro07" });
    const stored = await run(...confirming(preview, "the operator moved the route"));

    expect(opened.out).toMatch(/^note {2}jongro-stop-list\/jongro07 {2}the file already holds the stops TOPIS lists now, \d+% changed/m);
    expect(preview.out).toMatch(/^ {2}\+ stop 2 {2}새 정류장 1 \(100900901\)$/m);
    expect(preview.out).toMatch(/^warning {2}jongro-stop-list\/jongro07 {2}stations {2}\d+% of the stops change/m);
    expect(untouched).toEqual(route07);
    expect(stored).toMatchObject({ code: 0, out: expect.stringContaining("The app shows it within about 6 minutes.") });
    const after = (await routes().findOne({ _id: "jongro07" }))!;
    expect(after.stations.map(({ topisId, arsId, stationName }: Doc) => ({ topisId, arsId, stationName }))).toEqual(REROUTED);
    expect(after.stations.map(({ sequence }: Doc) => sequence)).toEqual(REROUTED.map((_, i) => i + 1));
    expect(after.stationsVersion).toMatch(/^[0-9a-f]{16}$/);
    expect(after.stationsVersion).not.toBe(route07.stationsVersion);
    expect(after.serviceHours).toHaveLength(REROUTED.length);
    expect([opened, preview, stored].filter(({ out, err }) => (out + err).includes(SEOUL_KEY))).toEqual([]);
    expect(JSON.stringify(await cli.logged())).not.toContain(SEOUL_KEY);
  });

  it("is not stored over what the server wrote after the change read it, and says that no change of the CLI did", async () => {
    const preview = await run("apply", editNameIn((await run("edit", "jongro-stop-list/jongro07")).out));
    const hours = [{ sequence: 1, firstTm: "0500", lastTm: "2359" }];

    const [refused] = await whileHeldAt(cli, [confirming(preview)], { command: "insert", namespace: "content.data_changes" }, () => routes().updateOne({ _id: "jongro07" }, { $set: { serviceHours: hours } }));

    expect(refused).toMatchObject({ code: 1, out: "", err: expect.stringMatching(/^REFUSED {2}jongro-stop-list\/jongro07 {2}something other than this CLI replaced it after you ran edit/) });
    expect(await routes().findOne({ _id: "jongro07" })).toEqual({ ...route07, serviceHours: hours });
    expect(await cli.logged()).toEqual([]);
  });

  it("never prints the key when the host that needs it does not answer, nor sends it to any other", async () => {
    const [silent, elsewhere] = await Promise.all([run("edit", "jongro-stop-list/jongro02"), run("apply", await edit("home-banners", ({ items }) => items.push({ type: "image", id: "x", imageUrl: PICTURE_WITH_KEY, alt: { ko: "공지" } })))]);

    expect(silent).toMatchObject({ code: 2, out: "", err: expect.stringContaining("ws.bus.go.kr did not answer") });
    expect(elsewhere).toMatchObject({ code: 1, err: expect.stringContaining("answers 404") });
    expect([silent, elsewhere].filter(({ out, err }) => (out + err).includes(SEOUL_KEY))).toEqual([]);
  });

  it("starts a route whose document is missing, at an hour when no bus runs", async () => {
    await routes().deleteOne({ _id: "jongro08" });

    const opened = await run("edit", "jongro-stop-list/jongro08");
    const stored = await run(...confirming(await run("apply", editNameIn(opened.out)), "its document was gone"));

    expect(opened.out).toContain("(new: not stored yet)");
    expect(stored.code).toBe(0);
    expect(await routes().findOne({ _id: "jongro08" })).toMatchObject({ stations: route08.stations, turnaroundTopisId: route08.turnaroundTopisId, stationsVersion: route08.stationsVersion });
  });

  it("warns that no undo takes a list away which puts right what another dataset names", async () => {
    const [near, missing] = ["100900064", "100900169"];
    await routes().updateOne({ _id: "jongro08" }, { $pull: { stations: { topisId: missing } } } as never);
    await cli.content().collection("datasets").updateOne({ _id: "bus-stops" as never }, { $set: { "data.stopAreas": [{ id: "pair", name: { ko: "두 정류소" }, stopIds: [near, missing] }] } });

    const repair = await cli.preview({ "jongro-stop-list/jongro08": () => undefined });
    await cli.storeBefore(cli.ready({ "jongro-stop-list/jongro08": () => undefined }));
    const refused = await cli.refusalOf("undo", 1);

    expect(repair.warnings.map(({ message }) => message)).toContainEqual(expect.stringMatching(/^undo could not put back .*stop-area\/pair .*"100900169" is neither a stop/));
    expect(refused.problems).toContainEqual(expect.objectContaining({ thing: "stop-area/pair" }));
  });

  it("cannot be opened without the key, and says which setting is missing", async () => {
    const refused = await cli.checkout.run(["edit", "jongro-stop-list/jongro07"], { ...cli.env, SEOUL_BUS_SERVICE_KEY: "" });

    expect(refused).toMatchObject({ code: 1, err: expect.stringMatching(/^REFUSED {2}SEOUL_BUS_SERVICE_KEY is not set/) });
  });
});

describe("bin/skkuverse-server: what a change needs besides the change", () => {
  it("compares the iOS system with the App Store's, says how long the old version stays, and names the check to run then", async () => {
    const raised = (minOsVersion: string) =>
      edit("app-version/ios", (gate) => {
        gate.minVersion = "3.7.0";
        gate.minOsVersion = minOsVersion;
      });

    const refused = await run("apply", await raised("16.0"));
    const preview = await run("apply", await raised("16.4"));
    const stored = await run(...confirming(preview, "3.6 cannot sign in"));

    expect(refused).toMatchObject({ code: 1, err: expect.stringContaining("needs iOS 16.4") });
    expect(preview.out).toMatch(/^warning .*phased release has finished/m);
    expect(stored.out).toContain("The app shows it within about 2 minutes.");
    expect(stored.out).toMatch(/^to prove it, once the app shows it {2}npm run app-gate:check$/m);
  });

  it("says that code goes first when the live release knows nothing of an id, and `check` says it too", async () => {
    const placed = await edit("transit-tab", ({ sections }) => sections[0].items.push({ kind: "bus", groupId: "jongro99" }));
    const refused = await run("apply", placed);
    const { data } = await datasetOf("transit-layout");
    data.sections[0].items.push({ kind: "bus", groupId: "jongro99" });
    await cli.content().collection("datasets").updateOne({ _id: "transit-layout" as never }, { $set: { data } });
    const checked = await run("check", "transit-tab");

    expect(refused.err).toContain('"jongro99" is not a bus group; the live release does not know it: if new code adds it, deploy that first and store this right after');
    expect(checked.err).toContain("deploy the code first and store the data right after");
  });
});
