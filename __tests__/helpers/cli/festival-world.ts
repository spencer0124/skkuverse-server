import fs from "node:fs";
import path from "node:path";
import type { Document } from "mongodb";
import type { MapPlaceDoc } from "../../../src/map/map.document";
import { type Sheet, toPlaceDocuments } from "../../../cli/kinds/festival-place";
import type { FestivalWindow } from "../../../cli/kinds/festival-window-time";
import type { Json, JsonObject, Target, World } from "../../../cli/kinds/kind";

const FIXTURES = path.join(__dirname, "../../nest/map/fixtures");

function fixture(file: string): JsonObject {
  const { _about, ...data } = JSON.parse(fs.readFileSync(path.join(FIXTURES, file), "utf8")) as JsonObject;
  void _about;
  return data;
}

export const eskaraSheet = (): Sheet => fixture("festival-places.sheet.json") as unknown as Sheet;

export const eskaraPlaceDocuments = (savedAt: Date): MapPlaceDoc[] => toPlaceDocuments(eskaraSheet(), "eskara-2026", savedAt);

export const eskaraFestival = (): JsonObject => (fixture("map-layer-sets.dataset.json").layerSets as JsonObject[])[0] as JsonObject;

export function festivalNamed(name: string, prefix: string): JsonObject {
  return JSON.parse(JSON.stringify(eskaraFestival()).replaceAll("eskara26_", prefix).replaceAll('"eskara-2026"', `"${name}"`)) as JsonObject;
}

export interface StoredFestivals {
  festivals?: Record<string, JsonObject>;
  sheets?: Record<string, Sheet>;
  windows?: Record<string, FestivalWindow>;
  placeDocuments?: MapPlaceDoc[];
  target?: Target;
  now?: string;
}

export function festivalWorld({ festivals = {}, sheets = {}, windows = {}, placeDocuments, target = "production", now = "2026-09-01T00:00:00Z" }: StoredFestivals): World {
  const byKind: Record<string, Record<string, unknown>> = { festival: festivals, "festival-places": sheets, "festival-window": windows, "mini-app": { "eskara-2026": {} } };
  const stored = placeDocuments ?? Object.entries(sheets).flatMap(([name, sheet]) => toPlaceDocuments(sheet, name, new Date("2026-08-01T00:00:00Z")));
  return {
    target,
    now: new Date(now),
    value: (address) => {
      const [kind = "", name = ""] = address.split("/");
      return Promise.resolve((byKind[kind]?.[name] ?? null) as Json | null);
    },
    names: (kind) => Promise.resolve(Object.keys(byKind[kind] ?? {})),
    documents: <D extends Document>(_place: unknown, filter: Document) => Promise.resolve(stored.filter(({ layerSetId }) => layerSetId === filter.layerSetId) as unknown as D[]),
    fetch: () => Promise.reject(new Error("no network")),
  };
}

const DAY_MS = 24 * 60 * 60 * 1000;
const FIXTURE_DAYS = ["2026-10-01", "2026-10-02", "2026-10-03"];

const dayAfterToday = (count: number): string => new Date(Date.now() + 9 * 60 * 60 * 1000 + count * DAY_MS).toISOString().slice(0, 10);

export const festivalDaysFromToday = (daysAhead: number): [string, string, string] => [dayAfterToday(daysAhead), dayAfterToday(daysAhead + 1), dayAfterToday(daysAhead + 2)];

export const movedTo = <T>(days: readonly string[], value: T): T =>
  JSON.parse(FIXTURE_DAYS.reduce((text, day, i) => text.replaceAll(day, days[i] as string), JSON.stringify(value))) as T;
