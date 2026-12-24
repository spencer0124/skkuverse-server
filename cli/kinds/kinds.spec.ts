import fs from "node:fs";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import { subwayTimetableFixtureFiles } from "../../__tests__/helpers/subway/timetables";
import { CATALOG, type DatasetName } from "../datasets/catalog";
import { EMPTY_DATA } from "../datasets/empty-data";
import { fieldsOf, listFields, opaqueFields, unknownKeys } from "./fields";
import type { DatasetKind, Json, JsonObject, Kind } from "./kind";
import { KINDS } from "./index";

const FIXTURES = path.join(__dirname, "../../__tests__/nest");

function fixture(relativePath: string): Json {
  const { _about, ...data } = JSON.parse(fs.readFileSync(path.join(FIXTURES, relativePath), "utf8")) as JsonObject;
  void _about;
  return data;
}

const withStopArea = (busStops: Json): Json => ({
  ...(busStops as JsonObject),
  topis: { "01220": { name: { en: "Hyehwa" } } },
  stopAreas: [{ id: "main-gate", name: { ko: "정문" }, stopIds: ["hssc-main-gate", "100900001"] }],
});

const DATA: Record<DatasetName, () => Json> = {
  "app-platform-gates": () => fixture("app-config/fixtures/app-platform-gates.dataset.json"),
  "bus-lane-corridor": () => fixture("bus/fixtures/bus-lane-corridor.dataset.json"),
  "bus-service-notices": () => fixture("bus/fixtures/bus-service-notices.dataset.json"),
  "bus-stops": () => withStopArea(fixture("bus/fixtures/bus-stops.dataset.json")),
  "campus-banners": () => fixture("ui/fixtures/campus-banners.dataset.json"),
  games: () => fixture("games/fixtures/games.dataset.json"),
  "home-layout": () => fixture("ui/fixtures/home-layout.dataset.json"),
  "hssc-route-line": () => fixture("bus/fixtures/hssc-route-line.dataset.json"),
  "jongro-route-attributes": () => fixture("bus/fixtures/jongro-route-attributes.dataset.json"),
  "journey-routes": () => fixture("journey/fixtures/journey-routes.dataset.json"),
  "map-layer-sets": () => fixture("map/fixtures/map-layer-sets.dataset.json"),
  miniapps: () => fixture("miniapps/fixtures/miniapps.dataset.json"),
  "skku-rest-days": () => fixture("calendar/fixtures/skku-rest-days.dataset.json"),
  "subway-station-coords": () => fixture("subway/fixtures/subway-station-coords.dataset.json"),
  "subway-timetables": () => JSON.parse(JSON.stringify(Object.fromEntries(subwayTimetableFixtureFiles().map(({ file, table }) => [path.basename(file, ".json"), table])))),
  "subway-topology": () => fixture("subway/fixtures/subway-topology.dataset.json"),
  "taxi-pool-places": () => fixture("taxi-pool/fixtures/taxi-pool-places.dataset.json"),
  "transit-layout": () => fixture("ui/fixtures/transit-layout.dataset.json"),
};

const DATASETS = Object.keys(CATALOG.datasets) as DatasetName[];
const isDatasetKind = (kind: Kind): kind is DatasetKind => "dataset" in kind;
const kindsOf = (dataset: DatasetName): DatasetKind[] => KINDS.filter(isDatasetKind).filter((kind) => kind.dataset === dataset);
const datasetThings = KINDS.filter(isDatasetKind).flatMap((kind) => kind.slice.list(DATA[kind.dataset]()).map((thing) => ({ kind, ...thing })));
const addressOf = ({ kind, name }: { kind: Kind; name: string }): string => (name === "" ? kind.kind : `${kind.kind}/${name}`);

describe("KINDS", () => {
  it.each(DATASETS)("put the things of %s together to the whole dataset, starting from the empty one", (dataset) => {
    const data = DATA[dataset]();

    const rebuilt = kindsOf(dataset).reduce((built, { slice }) => slice.list(data).reduce((next, thing) => slice.put(next, thing), built), EMPTY_DATA[dataset]);

    expect(rebuilt).toEqual(data);
  });

  it.each(DATASETS)("put a thing of %s back where it was, in the same order", (dataset) => {
    const data = DATA[dataset]();

    const changed = kindsOf(dataset).flatMap(({ kind, slice }) => slice.list(data).filter((thing) => JSON.stringify(slice.put(data, thing)) !== JSON.stringify(data)).map(({ name }) => `${kind}/${name}`));

    expect(changed).toEqual([]);
  });

  it("change only the one thing that is put", () => {
    const touched = datasetThings
      .filter(({ kind }) => !kind.kind.endsWith("-order"))
      .flatMap((thing) => {
        const data = DATA[thing.kind.dataset]();
        const removed = thing.kind.slice.put(data, { name: thing.name, value: null });
        return kindsOf(thing.kind.dataset)
          .filter(({ kind }) => !kind.endsWith("-order") && !(thing.kind.kind.startsWith("home-") && kind.startsWith("home-")))
          .flatMap((kind) => kind.slice.list(data).map((other) => ({ kind, ...other })))
          .filter((other) => addressOf(other) !== addressOf(thing))
          .filter((other) => !isDeepStrictEqual(other.kind.slice.list(removed).find(({ name }) => name === other.name)?.value, other.value))
          .map((other) => `${addressOf(thing)} changes ${addressOf(other)}`);
      });

    expect(touched).toEqual([]);
  });

  it("find the thing a problem of the whole dataset is in", () => {
    const busStops = DATA["bus-stops"]();
    const located = kindsOf("bus-stops").map(({ kind, slice }) => [
      kind,
      [["stops", 0, "photo", "original"], ["sequences", "campus-inja", "regular", 1, "note"], ["hssc", "stations", 2], ["topis", "01220", "name"], ["stopAreas", 0, "stopIds"]].map((at) => slice.locate(busStops, at)).filter((each) => each !== null),
    ]);

    expect(Object.fromEntries(located)).toEqual({
      stop: [{ name: ((busStops as JsonObject).stops as JsonObject[])[0]!.id, path: ["photo", "original"] }],
      "shuttle-route": [{ name: "campus-inja", path: ["regular", 1, "note"] }],
      "hssc-stations": [{ name: "", path: ["stations", 2] }],
      "jongro-stop": [{ name: "01220", path: ["name"] }],
      "stop-area": [{ name: "main-gate", path: ["stopIds"] }],
    });
  });

  it("say what each thing is in one sentence, under one name each", () => {
    expect(KINDS.filter(({ shows }) => shows.length < 30 || /[.\n]$/.test(shows)).map(({ kind }) => kind)).toEqual([]);
    expect(new Set(KINDS.map(({ kind }) => kind)).size).toBe(KINDS.length);
    expect(KINDS.filter(({ kind }) => !/^[a-z]+(?:-[a-z]+)*$/.test(kind)).map(({ kind }) => kind)).toEqual([]);
  });
});

describe("the fields of each kind", () => {
  const schemas = datasetThings.map((thing) => ({ address: addressOf(thing), value: thing.value, schema: fieldsOf(thing.kind, thing.name) }));

  it("accept every value the fixtures hold, with no unknown key", () => {
    const refused = schemas.flatMap(({ address, value, schema }) => {
      const parsed = schema.safeParse(value);
      const issues = parsed.success ? [] : parsed.error.issues;
      return [...issues, ...unknownKeys(schema, value)].map((issue) => `${address} ${issue.path.join(".")}: ${issue.message}`);
    });

    expect(refused).toEqual([]);
  });

  it("leave no field that would accept a misspelled key", () => {
    expect([...new Set(schemas.flatMap(({ address, schema }) => opaqueFields(schema).map((field) => `${address.split("/")[0]} ${field}`)))]).toEqual([]);
  });

  it("refuse a key added at any depth of any thing", () => {
    const MISSPELT = "imageURL";
    const objectsIn = (value: Json, at: Array<string | number> = []): Array<Array<string | number>> => {
      if (Array.isArray(value)) return value.slice(0, 2).flatMap((item, i) => objectsIn(item, [...at, i]));
      if (value === null || typeof value !== "object") return [];
      return [at, ...Object.entries(value).slice(0, 30).flatMap(([key, child]) => objectsIn(child, [...at, key]))];
    };
    const isNameKeyed = (address: string, at: Array<string | number>): boolean =>
      (address.startsWith("shuttle-route") && at.length === 0) ||
      (address === "subway-topology" && at.length === 1) ||
      (address.startsWith("jongro-route") && at.at(-1) === "transferLinesByArsId") ||
      (address.startsWith("festival") && at.at(-1) === "byCategory");

    const missed = schemas.flatMap(({ address, value, schema }) =>
      objectsIn(value)
        .filter((at) => !isNameKeyed(address, at))
        .filter((at) => {
          const copy = structuredClone(value);
          const parent = at.reduce<Json>((each, key) => (each as JsonObject)[key]!, copy) as JsonObject;
          parent[MISSPELT] = "x";
          return !unknownKeys(schema, copy).some((problem) => problem.path.at(-1) === MISSPELT);
        })
        .map((at) => `${address} ${at.join(".")}`),
    );

    expect(missed).toEqual([]);
  });

  it("describe every field agents edit by hand", () => {
    const EDITED_BY_HAND = ["home-banners", "campus-banners", "shuttle-exception", "shuttle-notice", "rest-day", "stop", "festival", "festival-places", "festival-window", "mini-app", "game", "taxi-place", "app-version"];
    const silent = KINDS.filter(({ kind }) => EDITED_BY_HAND.includes(kind)).flatMap((kind) => {
      const isFixed = ({ type }: { type: string }): boolean => /^"[^"]*"(?: or "[^"]*")*$/.test(type);
      const fields = listFields(fieldsOf(kind, kind.kind === "app-version" ? "ios" : "any")).filter((field) => !isFixed(field));
      const describedPrefixes = fields.filter((field) => field.description !== "").map((field) => field.path);
      return fields.filter((field) => !describedPrefixes.some((prefix) => field.path === prefix || field.path.startsWith(`${prefix}.`) || field.path.startsWith(`${prefix}[`))).map((field) => `${kind.kind} ${field.path}`);
    });

    expect(silent).toEqual([]);
  });
});
