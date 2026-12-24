import { checkedLayerSet, type LayerSet } from "../../src/map/layer-set/map-layer-set.schema";
import type { Sheet } from "./festival-place";
import { misfits } from "./festival-places";
import { type FestivalWindow, isAhead } from "./festival-window-time";
import { datasetKind, type Json, type JsonObject, type Problem, type World } from "./kind";
import { nameLabel } from "./labels";
import { itemsIn } from "./slices";

const MINUTES_A_DAY = 24 * 60;

const lastDayOf = (festival: JsonObject): number => {
  const days = checkedLayerSet.safeParse(festival).data?.facets.flatMap(({ options }) => options.flatMap(({ window }) => (window === null ? [] : [window.until.getTime()]))) ?? [];
  return Math.max(-Infinity, ...days);
};

async function otherFestivals(name: string, world: World): Promise<Array<{ name: string; festival: JsonObject }>> {
  const others = (await world.names("festival")).filter((other) => other !== name);
  return Promise.all(others.map(async (other) => ({ name: other, festival: (await world.value(`festival/${other}`)) as JsonObject })));
}

const idsOf = (festival: JsonObject, field: "layers" | "chips"): string[] => ((festival[field] ?? []) as JsonObject[]).map(({ id }) => String(id));

/** `eskara26_` for `eskara-2026`: a layer's id names its festival. */
const idPrefixOf = (name: string): string => `${name.replace(/-20(?=\d\d$)/, "").replaceAll("-", "")}_`;

function withPrefix(value: Json, from: string, to: string): Json {
  if (typeof value === "string") return value.startsWith(from) ? `${to}${value.slice(from.length)}` : value;
  if (Array.isArray(value)) return value.map((item) => withPrefix(item, from, to));
  return value === null || typeof value !== "object" ? value : Object.fromEntries(Object.entries(value).map(([key, child]) => [key, withPrefix(child, from, to)]));
}

const EMPTY_NAME = { ko: "" };

/** The newest festival's layers, chips and categories under the new one's ids; its name and its days are left to fill in. */
async function starter(name: string, world: World): Promise<JsonObject | null> {
  const [newest] = (await otherFestivals(name, world)).sort((a, b) => lastDayOf(b.festival) - lastDayOf(a.festival));
  if (newest === undefined) return null;
  const copy = withPrefix(newest.festival, idPrefixOf(newest.name), idPrefixOf(name)) as JsonObject;
  const facets = (copy.facets as JsonObject[]).map((facet) =>
    facet.source === "hours" ? { ...facet, options: (facet.options as JsonObject[]).map((day) => ({ ...day, label: EMPTY_NAME, from: "", until: "" })) } : facet,
  );
  return { ...copy, layerSetId: name, name: EMPTY_NAME, facets };
}

async function sharedIds(name: string, festival: JsonObject, world: World): Promise<Problem[]> {
  const others = await otherFestivals(name, world);
  return (["layers", "chips"] as const).flatMap((field) =>
    idsOf(festival, field).flatMap((id, i) => {
      const owner = others.find((other) => idsOf(other.festival, field).includes(id));
      return owner === undefined ? [] : [{ path: [field, i, "id"], message: `"${id}" is also in festival/${owner.name}, so what a rider switched off there would be off here; start it with "${idPrefixOf(name)}"` }];
    }),
  );
}

/** Problems this change gives the places that are on the map already. */
async function newMisfits(name: string, { before, after }: { before: JsonObject | null; after: JsonObject }, world: World): Promise<Problem[]> {
  const sheet = (await world.value(`festival-places/${name}`)) as Sheet | null;
  if (sheet === null || before === null) return [];
  const [old, next] = await Promise.all([before, after].map((layers) => misfits(sheet, { name, layers }, world)));
  const known = new Set((old ?? []).map((problem) => JSON.stringify(problem)));
  return (next ?? []).filter((problem) => !known.has(JSON.stringify(problem))).map(({ path, message }) => ({ path: [], message: `festival-places/${name} would no longer fit: ${path.join(".")} ${message}` }));
}

async function stillNeeded(name: string, world: World): Promise<Problem[]> {
  const window = (await world.value(`festival-window/${name}`)) as FestivalWindow | null;
  if (isAhead(window, world.now)) return [{ path: [], message: `its window is still on, and the festival would leave the map: \`remove festival-window/${name}\` first, which is enough to take the festival down` }];
  const places = await world.value(`festival-places/${name}`);
  return places === null ? [] : [{ path: [], message: `its places are still stored, and nothing could show them: \`remove festival-places/${name}\` first` }];
}

const minutesOf = (clock: string): number => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3));

const covers = ({ start, end }: { start: string; end: string }, minute: number): boolean => {
  const [from, until] = [minutesOf(start), minutesOf(end)];
  return from < until ? minute >= from && minute < until : minute >= from || minute < until;
};

const clockText = (minute: number): string => `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;

/** Layers that take turns should meet: together they crowd the map, and between them it opens with neither. */
function turnWarnings({ layers }: LayerSet): Problem[] {
  const scheduled = layers.flatMap(({ id, defaultVisibleWhen }) => (defaultVisibleWhen.kind === "scheduled" ? [{ id, windows: defaultVisibleWhen.windows }] : []));
  if (scheduled.length < 2) return [];
  const shownAt = Array.from({ length: MINUTES_A_DAY }, (_, minute) => scheduled.filter(({ windows }) => windows.some((window) => covers(window, minute))).map(({ id }) => id));
  const [crowded, empty] = [shownAt.findIndex((ids) => ids.length > 1), shownAt.findIndex((ids) => ids.length === 0)];
  return [
    ...(crowded < 0 ? [] : [{ path: ["layers"], message: `${shownAt[crowded]?.join(" and ")} are both on by default at ${clockText(crowded)}; let one start when the other ends` }]),
    ...(empty < 0 ? [] : [{ path: ["layers"], message: `none of ${scheduled.map(({ id }) => id).join(", ")} is on by default at ${clockText(empty)}; let their windows cover the whole day` }]),
  ];
}

export default datasetKind<JsonObject>({
  kind: "festival",
  shows: "A festival's map: its layers, filter chips, day tabs and first camera position, without the places on it",
  dataset: "map-layer-sets",
  slice: itemsIn(["layerSets"], { id: "layerSetId" }),
  label: nameLabel,
  starter,
  async problems({ verb, name, before, after }, world) {
    if (after === null) return stillNeeded(name, world);
    if (verb !== "apply") return [];
    return [...(await sharedIds(name, after, world)), ...(await newMisfits(name, { before, after }, world))];
  },
  warnings(stored) {
    const festival = checkedLayerSet.safeParse(stored).data;
    return festival === undefined ? [] : turnWarnings(festival);
  },
});
