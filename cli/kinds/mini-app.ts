import { z } from "zod";
import { registryFile } from "../../src/miniapps/miniapps.schema";
import { WEB_ORIGIN } from "../../src/infra/origins";
import { type Change, datasetKind, type Json, type JsonObject, type Problem, type Slice, type World } from "./kind";
import { pictureProblem } from "./pictures";
import { itemOf, itemsIn, keysOf, schemaAt } from "./slices";

const entries = itemsIn(["index", "miniApps"]);
const details = keysOf(["details"]);

/** One mini app is an entry of the list and the detail stored under the same id. */
const listedWithDetail: Slice = {
  isWhole: false,
  idPaths: [
    ["entry", "id"],
    ["detail", "id"],
  ],
  list: (data) => {
    const detailById = new Map(details.list(data).map(({ name, value }) => [name, value]));
    return entries.list(data).map(({ name, value }) => ({ name, value: { entry: value, detail: detailById.get(name) ?? null } }));
  },
  put: (data, { name, value }) => {
    const { entry = null, detail = null } = (value ?? {}) as { entry?: Json; detail?: Json };
    return details.put(entries.put(data, { name, value: entry }), { name, value: detail });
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

const LOGOS = ["homeLogo", "shellLogo"] as const;

const siteLogo = (miniApp: MiniApp | null, field: (typeof LOGOS)[number]): string | null => {
  const logo = miniApp?.entry[field] as { kind?: string; path?: string } | undefined;
  return logo?.kind === "remote" ? `${WEB_ORIGIN}${String(logo.path)}` : null;
};

async function missingLogos({ verb, before, after }: Change<MiniApp>, world: World): Promise<Problem[]> {
  const added = verb === "apply" ? LOGOS.map((field) => ({ field, url: siteLogo(after, field) })).filter(({ field, url }) => url !== siteLogo(before, field)) : [];
  const found = await Promise.all(added.map(async ({ field, url }) => ({ path: ["entry", field, "path"], message: url && (await pictureProblem(url, world)) })));
  return found.flatMap(({ path, message }) => (message === null ? [] : [{ path, message }]));
}

export default datasetKind<MiniApp>({
  kind: "mini-app",
  shows: "A mini app: its tile (name, icon, place in the list) and the page it opens",
  dataset: "miniapps",
  slice: listedWithDetail,
  label: ({ entry }) => `${String(entry.name)}${entry.hidden === true ? ", hidden" : ""}`,
  problems: missingLogos,
});
