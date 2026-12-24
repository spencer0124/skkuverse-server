import { z } from "zod";
import { registryFile } from "../../src/miniapps/miniapps.schema";
import { datasetKind, type Json, type JsonObject, type Slice } from "./kind";
import { itemOf, itemsIn, keysOf, schemaAt } from "./slices";

const entries = itemsIn(["index", "miniApps"]);
const details = keysOf(["details"]);

/** One mini app is an entry of the list and the detail stored under the same id. */
const listedWithDetail: Slice = {
  isWhole: false,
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

export default datasetKind<{ entry: JsonObject; detail: JsonObject }>({
  kind: "mini-app",
  shows: "A mini app: its tile (name, icon, place in the list) and the page it opens",
  dataset: "miniapps",
  slice: listedWithDetail,
  label: ({ entry }) => `${String(entry.name)}${entry.hidden === true ? ", hidden" : ""}`,
});
