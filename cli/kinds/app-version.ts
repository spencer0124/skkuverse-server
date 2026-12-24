import { APP_STORE_LISTING_URL } from "../../src/app-config/app-config.constants";
import { type Change, datasetKind, type JsonObject, type Problem, type World } from "./kind";
import { keysOf } from "./slices";

const APP_STORE_ID = APP_STORE_LISTING_URL.ios.replace(/^.*\/id/, "");
const APP_STORE_LOOKUP_URL = `https://itunes.apple.com/lookup?id=${APP_STORE_ID}&country=kr`;

function isAbove(version: string, other: string): boolean {
  const [left, right] = [version, other].map((each) => each.split(".").map(Number)) as [number[], number[]];
  const at = left.findIndex((part, i) => part !== (right[i] ?? 0));
  return at !== -1 && (left[at] ?? 0) > (right[at] ?? 0);
}

/** Only Apple tells its live version to anyone who asks; Google's has to be looked up by hand. */
async function floorAboveStore({ verb, name, before, after }: Change<JsonObject>, world: World): Promise<Problem[]> {
  if (verb !== "apply" || name !== "ios" || after === null || after.minVersion === before?.minVersion) return [];
  const answer = (await (await world.fetch(APP_STORE_LOOKUP_URL)).json()) as { results?: Array<{ version?: string }> };
  const live = answer.results?.[0]?.version;
  if (live === undefined) return [{ path: ["minVersion"], message: "the App Store names no live version to compare it with" }];
  if (!isAbove(String(after.minVersion), live)) return [];
  return [{ path: ["minVersion"], message: `above ${live}, the version the App Store has now: everyone would be told to update to something they cannot get` }];
}

export default datasetKind<JsonObject>({
  kind: "app-version",
  shows: "The oldest app version that still opens on ios or android; an older one must update first",
  dataset: "app-platform-gates",
  slice: keysOf([], { names: ["ios", "android"] }),
  label: ({ minVersion }) => `${String(minVersion)} or newer`,
  problems: floorAboveStore,
  alwaysThere: "the app asks for both platforms at every start",
});
