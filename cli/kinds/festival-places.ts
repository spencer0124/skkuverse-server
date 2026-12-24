import { parseMiniAppTarget } from "../../src/shared/miniapp-target.util";
import { checkedLayerSet, type LayerSet } from "../../src/map/layer-set/map-layer-set.schema";
import type { MapPlaceDoc } from "../../src/map/map.document";
import { overlayPlaceDoc } from "../../src/map/map.schema";
import { refuse } from "../output/answer";
import { fitProblems } from "./festival-fit";
import { lostPlaces, type Sheet, sheetFields, toPlaceDocuments, toSheet } from "./festival-place";
import { collectionKind, type JsonObject, type Problem, type World } from "./kind";
import { isAhead, type FestivalWindow } from "./festival-window-time";

const PLACES = { database: "MONGO_EVENTMAP_DB_NAME", collection: "places" } as const;

/** Written in place of a real account in a sheet that is only an example. */
const EXAMPLE_HANDLE = /example_club_/i;

async function lossProblems(name: string, world: World): Promise<Problem[]> {
  const lost = lostPlaces(await world.documents<MapPlaceDoc>(PLACES, { layerSetId: name }), name);
  return lost.map(({ id, loss }) => ({ path: [`places[${id}]`], message: loss }));
}

const festivalOf = async (name: string, world: World): Promise<LayerSet | null> => checkedLayerSet.safeParse(await world.value(`festival/${name}`)).data ?? null;

async function miniAppsNamedIn({ places }: Sheet, world: World): Promise<ReadonlyMap<string, unknown>> {
  const targets = places.flatMap(({ actions = [] }) => actions.filter(({ actionType }) => actionType === "miniapp").map(({ actionValue }) => parseMiniAppTarget(actionValue)?.id));
  const ids = [...new Set(targets)].filter((id) => id !== undefined);
  const stored = await Promise.all(ids.map(async (id) => [id, await world.value(`mini-app/${id}`)] as const));
  return new Map(stored.filter(([, miniApp]) => miniApp !== null));
}

/** Nothing when the festival itself is missing or broken: that has its own problem. */
export async function misfits(sheet: Sheet, festival: { name: string; layers?: JsonObject | null }, world: World): Promise<Problem[]> {
  const layerSet = festival.layers === undefined ? await festivalOf(festival.name, world) : (checkedLayerSet.safeParse(festival.layers).data ?? null);
  return layerSet === null ? [] : fitProblems(sheet, layerSet, await miniAppsNamedIn(sheet, world));
}

const examples = ({ places }: Sheet): Problem[] =>
  places.filter((place) => EXAMPLE_HANDLE.test(JSON.stringify(place))).map(({ id }) => ({ path: [`places[${id}]`], message: "names an example_club_ account, which stands for a real one: this is an example sheet, and riders would open that account" }));

export default collectionKind<Sheet, MapPlaceDoc>({
  kind: "festival-places",
  shows: "Every pin, area and line on a festival's map, with opening hours, buttons and the sheet a tap opens: the whole festival in one file",
  fields: sheetFields,
  documents: {
    ...PLACES,
    filter: (name) => (name === undefined ? {} : { layerSetId: name }),
    key: ["_id"],
    nameOf: ({ layerSetId }) => layerSetId,
    schema: overlayPlaceDoc,
    toValue: toSheet,
    toDocuments: toPlaceDocuments,
  },
  label: ({ places }) => (places.length === 1 ? "1 place" : `${places.length} places`),
  async toFile(stored, name, world) {
    const problems = await lossProblems(name, world);
    if (problems.length > 0) {
      throw refuse({ things: [`festival-places/${name}`], why: "some places are stored in a way this file cannot write back exactly, so storing it would change them unseen; correct them in the database first", problems: problems.map(({ path, message }) => ({ thing: `festival-places/${name}`, path: path.join("."), message })) });
    }
    return stored as Sheet;
  },
  async starter(name, world) {
    const festival = await festivalOf(name, world);
    const category = Object.keys(festival?.itemDefaults.byCategory ?? {})[0] ?? "";
    return { campus: festival?.campus ?? "nsc", places: [{ id: "", category, title: { ko: "" }, lat: 0, lng: 0, hours: [{ startAt: "", endAt: "" }], order: 10 }] };
  },
  toStored: (file, name, world) => toSheet(toPlaceDocuments(file, name, world.now), name),
  async problems({ verb, name, before, after }, world) {
    const lost = before === null ? [] : await lossProblems(name, world);
    if (after === null) {
      const window = (await world.value(`festival-window/${name}`)) as FestivalWindow | null;
      return isAhead(window, world.now) ? [...lost, { path: [], message: `the festival's window is still on, and its map would be empty: \`remove festival-window/${name}\` first, which is enough to take the festival down` }] : lost;
    }
    if ((await world.value(`festival/${name}`)) === null) return [...lost, { path: [], message: `there is no festival/${name}, so no layer could show them: add it in the same \`edit\`` }];
    if (verb !== "apply") return lost;
    return [...lost, ...(world.target === "production" ? examples(after) : []), ...(await misfits(after, { name }, world))];
  },
  warnings: (stored, name, world) => misfits(stored, { name }, world),
});
