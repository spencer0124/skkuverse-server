import { z } from "zod";

const { checkCatalogShape } = require("../../scripts/lib/datasets/catalog-shape");

const fn = () => undefined;

function catalog(): Record<string, any> {
  return {
    collections: {
      schedules: { database: "MONGO_DB_NAME_BUS_CAMPUS", name: "bus_schedules", projection: { _id: 0 }, keyOf: fn, fromFile: fn, splitExpired: fn, applyCommand: fn },
      routes: { database: "MONGO_DB_NAME_BUS_CAMPUS", name: "jongro_routes", projection: { stations: 1 }, keyOf: fn },
    },
    sources: { busGroups: { owner: "src/bus", has: fn, ids: fn } },
    datasets: {
      games: { owner: "src/games", schema: z.object({}), referencesOf: fn, idsOf: fn },
      "bus-stops": { owner: "src/bus/stops", schema: z.object({}), collections: ["schedules", "routes"], issuesOf: fn, referencesOf: fn, reads: ["tables"], recheckTriggers: ["games"] },
      tables: { owner: "src/subway/timetable", parts: { schema: z.object({}), keyOf: fn, summaryOf: fn, changesOf: fn }, referencesOf: fn },
    },
  };
}

function problemsOf(edit: (c: Record<string, any>) => void): string[] {
  const c = catalog();
  edit(c);
  try {
    checkCatalogShape(c);
  } catch (error) {
    return (error as Error).message.split("\n").slice(1).map((line) => line.trim());
  }
  return [];
}

describe("checkCatalogShape", () => {
  it("accepts a catalog whose entries have the shape the data tool reads", () => {
    expect(() => checkCatalogShape(catalog())).not.toThrow();
  });

  it.each([
    ["a dataset with no referencesOf", (c: any) => delete c.datasets.games.referencesOf, "datasets.games.referencesOf: must be a function"],
    ["a dataset with no owner", (c: any) => delete c.datasets.games.owner, "datasets.games.owner"],
    ["a dataset with both a schema and parts", (c: any) => (c.datasets.tables.schema = z.object({})), "datasets.tables: exactly one of schema or parts"],
    ["a dataset with neither a schema nor parts", (c: any) => delete c.datasets.games.schema, "datasets.games: exactly one of schema or parts"],
    ["a misspelled optional key", (c: any) => (c.datasets["bus-stops"].recheckTrigers = ["games"]), 'datasets.bus-stops: unrecognized key "recheckTrigers"'],
    ["a schema that is not a zod schema", (c: any) => (c.datasets.games.schema = {}), "datasets.games.schema: must be a zod schema"],
    ["a collection with no keyOf", (c: any) => delete c.collections.routes.keyOf, "collections.routes.keyOf: must be a function"],
    ["a collection read from a file with no applyCommand", (c: any) => delete c.collections.schedules.applyCommand, "collections.schedules: fromFile needs applyCommand"],
    ["a source with no has", (c: any) => delete c.sources.busGroups.has, "sources.busGroups.has: must be a function"],
    ["a dataset that reads an undeclared collection", (c: any) => c.datasets["bus-stops"].collections.push("buildings"), 'datasets.bus-stops.collections: "buildings" is not in collections'],
    ["a dataset that reads an unknown dataset", (c: any) => (c.datasets["bus-stops"].reads = ["tabels"]), 'datasets.bus-stops.reads: "tabels" is not in datasets'],
    ["a dataset rechecked after an unknown dataset", (c: any) => (c.datasets["bus-stops"].recheckTriggers = ["gams"]), 'datasets.bus-stops.recheckTriggers: "gams" is not in datasets'],
  ])("refuses %s, naming where", (_label, edit, expected) => {
    expect(problemsOf(edit as (c: Record<string, any>) => void).join("\n")).toContain(expected);
  });
});
