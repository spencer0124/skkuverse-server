import { z } from "zod";
import { registryFile } from "../../src/miniapps/miniapps.schema";
import { WEB_ORIGIN } from "../../src/infra/origins";
import { parseMiniAppTarget } from "../../src/shared/miniapp-target.util";
import type { Sheet } from "./festival-place";
import { isShowingOrUpcoming, type FestivalWindow } from "./festival-window-time";
import { type Change, datasetKind, type Json, type JsonObject, type Problem, type Slice, type World } from "./kind";
import { pictureProblem } from "./pictures";
import { itemOf, itemsIn, keysOf, schemaAt } from "./slices";

const entries = itemsIn(["index", "miniApps"]);
const details = keysOf(["details"]);

const listedWithDetail: Slice = {
  isWhole: false,
  isList: true,
  idPaths: [
    ["entry", "id"],
    ["detail", "id"],
  ],
  list: (data) => {
    const detailById = new Map(details.list(data).map(({ name, value }) => [name, value]));
    return entries.list(data).map(({ name, value }) => ({ name, value: { entry: value, detail: detailById.get(name) ?? null } }));
  },
  put: (data, { name, value, listOrder }) => {
    const { entry = null, detail = null } = (value ?? {}) as { entry?: Json; detail?: Json };
    return details.put(entries.put(data, { name, value: entry, ...(listOrder !== undefined && { listOrder }) }), { name, value: detail });
  },
  locate: (data, path) => {
    const inEntry = entries.locate(data, path);
    if (inEntry) return { name: inEntry.name, path: ["entry", ...inEntry.path] };
    const inDetail = details.locate(data, path);
    return inDetail && { name: inDetail.name, path: ["detail", ...inDetail.path] };
  },
  schemaOf: () => z.strictObject({ entry: itemOf(schemaAt(registryFile, ["index", "miniApps"])), detail: schemaAt(registryFile, ["details", "*"]) }),
};

type MiniApp = { entry: JsonObject; detail: JsonObject };

const DETAIL_VERSION = 1;

const LOGOS = ["homeLogo", "shellLogo"] as const;

const siteLogo = (miniApp: MiniApp | null, field: (typeof LOGOS)[number]): string | null => {
  const logo = miniApp?.entry[field] as { kind?: string; path?: string } | undefined;
  return logo?.kind === "remote" ? `${WEB_ORIGIN}${String(logo.path)}` : null;
};

async function missingLogos({ before, after }: Change<MiniApp>, world: World): Promise<Problem[]> {
  const added = LOGOS.map((field) => ({ field, url: siteLogo(after, field) })).filter(({ field, url }) => url !== siteLogo(before, field));
  const found = await Promise.all(added.map(async ({ field, url }) => ({ path: ["entry", field, "path"], message: url && (await pictureProblem(url, world)) })));
  return found.flatMap(({ path, message }) => (message === null ? [] : [{ path, message }]));
}

async function stillOnFestival(name: string, world: World): Promise<Problem[]> {
  const festivals = await world.names("festival-window");
  const found = await Promise.all(
    festivals.map(async (festival) => {
      if (!isShowingOrUpcoming((await world.value(`festival-window/${festival}`)) as FestivalWindow | null, world.now)) return [];
      const sheet = (await world.value(`festival-places/${festival}`)) as Sheet | null;
      const places = (sheet?.places ?? []).filter(({ actions = [] }) => actions.some(({ actionType, actionValue }) => actionType === "miniapp" && parseMiniAppTarget(actionValue)?.id === name));
      return places.length === 0 ? [] : [{ path: [], message: `festival-places/${festival} still opens it from ${places.map(({ id }) => id).join(", ")}, and those buttons would vanish from the map: take them out first` }];
    }),
  );
  return found.flat();
}

const ORDER_STEP = 10;

async function starter(id: string, world: World): Promise<MiniApp> {
  const others = await Promise.all((await world.names("mini-app")).map(async (name) => (await world.value(`mini-app/${name}`)) as MiniApp | null));
  const last = Math.max(0, ...others.map((other) => Number(other?.entry.order ?? 0)));
  return {
    entry: { id, name: "", order: last + ORDER_STEP, homeLogo: { kind: "emoji", emoji: "" }, hidden: true },
    detail: { version: DETAIL_VERSION, id, startUrl: "", verified: false, relatedLinks: [] },
  };
}

export default datasetKind<MiniApp>({
  kind: "mini-app",
  shows: "A mini app: its tile (name, icon, place in the list) and the page it opens; `home-sections` places the tile on the home screen, and both fit in one `edit`",
  dataset: "miniapps",
  slice: listedWithDetail,
  label: ({ entry }) => `${String(entry.name)}${entry.hidden === true ? ", hidden" : ""}`,
  rank: ({ entry }) => Number(entry.order),
  starter,
  problems: (change, world) => (change.after === null ? stillOnFestival(change.name, world) : missingLogos(change, world)),
});
