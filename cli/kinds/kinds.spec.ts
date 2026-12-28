import fs from "node:fs";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import { DATA } from "../../__tests__/helpers/cli/dataset-fixtures";
import { sequenceStopFields, stopFields } from "../../src/bus/stops/bus-stops.schema";
import { CATALOG, type DatasetName } from "../datasets/catalog";
import { EMPTY_DATA } from "../datasets/empty-data";
import { fieldsOf, listFields, opaqueFields, unknownKeys } from "./fields";
import type { DatasetKind, Json, JsonObject, Kind } from "./kind";
import { KINDS } from "./index";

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

  const isFixed = ({ type }: { type: string }): boolean => /^"[^"]*"(?: or "[^"]*")*$/.test(type);
  const fieldsIn = (kind: Kind) => listFields(fieldsOf(kind, kind.kind === "app-version" ? "ios" : "any")).filter((field) => !isFixed(field));

  it("describe every field agents edit by hand; what a script writes names the script instead", () => {
    const byScript = KINDS.filter(({ madeBy, kind }) => madeBy !== undefined && kind !== "bus-lane-path").map(({ kind }) => kind);

    const silent = KINDS.filter(({ kind }) => !byScript.includes(kind) && !kind.startsWith("festival")).flatMap((kind) => fieldsIn(kind).filter(({ description }) => description === "").map(({ path: at }) => `${kind.kind} ${at}`));

    expect(byScript).toEqual(["subway-timetable"]);
    expect(silent).toEqual([]);
  });

  it("describe a festival's fields one by one or by the object that holds them", () => {
    const silent = KINDS.filter(({ kind }) => kind.startsWith("festival")).flatMap((kind) => {
      const described = fieldsIn(kind).filter(({ description }) => description !== "").map((field) => field.path);
      return fieldsIn(kind).filter(({ path: at }) => !described.some((prefix) => at === prefix || at.startsWith(`${prefix}.`) || at.startsWith(`${prefix}[`))).map((field) => `${kind.kind} ${field.path}`);
    });

    expect(silent).toEqual([]);
  });
});

describe("the fields a dataset kind declares", () => {
  const objectsIn = (schema: z.ZodType): unknown[] => {
    const found: unknown[] = [];
    z.toJSONSchema(schema, { io: "input", unrepresentable: "any", override: ({ zodSchema }) => void (zodSchema._zod.def.type === "object" && found.push(zodSchema)) });
    return found;
  };

  const ownLists = (dataset: DatasetName, fields: z.ZodType): unknown[] => {
    const folder = path.resolve(__dirname, "../..", CATALOG.datasets[dataset].owner);
    const exported = fs
      .readdirSync(folder)
      .filter((file) => file.endsWith(".schema.ts"))
      .flatMap((file) => Object.values(require(path.join(folder, file)) as Record<string, unknown>));
    const servers = new Set(exported.filter((each) => each instanceof z.ZodType).flatMap(objectsIn));
    return objectsIn(fields).filter((each) => !servers.has(each));
  };

  it("are lists that the dataset's .schema files export, never one the kind writes itself", () => {
    const declaring = KINDS.filter(isDatasetKind).flatMap(({ kind, dataset, fields }) => (fields === undefined ? [] : [{ kind, dataset, fields }]));

    expect(declaring.length).toBeGreaterThan(0);
    expect(declaring.filter(({ dataset, fields }) => ownLists(dataset, fields).length > 0).map(({ kind }) => kind)).toEqual([]);
  });

  it("are told apart by the schema object, not by the names in it", () => {
    expect(ownLists("bus-stops", z.record(z.string(), z.array(sequenceStopFields)))).toEqual([]);
    expect(ownLists("bus-stops", z.strictObject(stopFields.shape))).toHaveLength(1);
    expect(ownLists("bus-stops", z.record(z.string(), z.strictObject({ other: z.string() })))).toHaveLength(1);
  });
});
