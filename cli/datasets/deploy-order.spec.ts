import { DATA } from "../../__tests__/helpers/cli/dataset-fixtures";
import { CATALOG, type DatasetName } from "./catalog";
import { checkContent } from "./checks";
import { withDeployOrder } from "./deploy-order";

type Data = Record<string, any>;

const STORED = Object.fromEntries(Object.entries(DATA).flatMap(([name, read]) => (name === "subway-timetables" ? [] : [[name, read()]])));

function judged(dataset: DatasetName, change: (data: Data) => void, judge: "release" | "checkout" = "release"): string[] {
  const data = structuredClone(STORED[dataset]) as Data;
  change(data);
  return checkContent(CATALOG, dataset, data, STORED).issues.map((issue) => withDeployOrder(issue, judge).message);
}

const taken = <T>(record: Record<string, T>, key: string): T => {
  const value = record[key] as T;
  delete record[key];
  return value;
};

const withoutGroup = (layout: Data, groupId: string): void => {
  for (const section of layout.sections) section.items = section.items.filter((item: Data) => item.groupId !== groupId);
};
const withoutStation = (layout: Data): void => {
  for (const section of layout.sections) section.items = section.items.filter((item: Data) => item.stationId !== "hyehwa");
};
const onOurHost = (registry: Data): void => {
  registry.index.miniApps.push({ id: "brand-new", name: "New", order: 99, homeLogo: { kind: "emoji", emoji: "🆕" } });
  registry.details["brand-new"] = { version: 1, id: "brand-new", startUrl: "https://brand-new.mini.skkuverse.com/", verified: true, relatedLinks: [] };
};
const withoutMiniApp = (registry: Data): void => {
  registry.index.miniApps = registry.index.miniApps.filter(({ id }: Data) => id !== "playlist");
  delete registry.details.playlist;
};

describe("withDeployOrder", () => {
  it.each<[string, DatasetName, (data: Data) => void]>([
    ["a bus group on the transit tab", "transit-layout", (layout) => layout.sections[0].items.push({ kind: "bus", groupId: "nope" })],
    ["a station on the transit tab", "transit-layout", (layout) => layout.sections[0].items.push({ kind: "subway", stationId: "nope" })],
    ["a notice of a service", "bus-service-notices", ({ services }) => (services.nope = { notices: [], suspend: null })],
    ["the stops of a service", "bus-stops", ({ sequences }) => (sequences.nope = structuredClone(sequences["campus-inja"]))],
    ["a station a stop links to", "bus-stops", ({ stops }) => (stops[0].subwayStationId = "nope")],
    ["a Jongro route", "jongro-route-attributes", ({ routes }) => (routes.jongro99 = structuredClone(routes.jongro07))],
    ["a station's pin", "subway-station-coords", ({ stations }) => (stations.nope = { lat: 37.5, lng: 127 })],
    ["a mini app we host", "miniapps", onOurHost],
    ["a game we host", "games", ({ games }) => games.push({ id: "nope", entryUrl: "https://nope.game.skkuverse.com/", enabled: true, minHostProtocol: 1 })],
  ])("says to deploy the code first for %s that it does not know", (_what, dataset, change) => {
    expect(judged(dataset, change)).toEqual(expect.arrayContaining([expect.stringMatching(/the live release does not know it: if new code adds it, deploy that first and store this right after$/)]));
  });

  it.each<[string, DatasetName, (data: Data) => void]>([
    ["a bus group", "transit-layout", (layout) => withoutGroup(layout, "jongro08")],
    ["a station", "transit-layout", withoutStation],
    ["a Jongro route", "jongro-route-attributes", ({ routes }) => void taken(routes, "jongro07")],
    ["a station's pin", "subway-station-coords", ({ stations }) => void taken(stations, "hyehwa")],
    ["a mini app we host", "miniapps", withoutMiniApp],
    ["a shuttle service with estimates", "bus-stops", ({ sequences }) => void taken(sequences, "campus-inja")],
  ])("says to deploy the code without %s first, when it still serves it", (_what, dataset, change) => {
    expect(judged(dataset, change)).toEqual(expect.arrayContaining([expect.stringMatching(/the live release still serves it: deploy the code without it first and store this right after$/)]));
  });

  it("tells `check`, which judges by the checkout, that the deploy comes before the data", () => {
    expect(judged("transit-layout", (layout) => withoutGroup(layout, "jongro08"), "checkout")).toEqual([`bus group "jongro08" is not placed; if this checkout's code adds or drops it, deploy the code first and store the data right after`]);
  });

  it("leaves a problem no deploy settles as it is", () => {
    const twice = (layout: Data): void => void layout.sections[0].items.push(structuredClone(layout.sections[1].items[0]));

    expect(judged("transit-layout", twice)).toEqual([expect.stringMatching(/is placed more than once$/)]);
    expect(withDeployOrder({ message: 'bus group "campus" is not placed in section "nsc"' }, "release").message).toBe('bus group "campus" is not placed in section "nsc"');
  });
});
