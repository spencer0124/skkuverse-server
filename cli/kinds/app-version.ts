import { APP_STORE_LISTING_URL } from "../../src/app-config/app-config.constants";
import { type Change, datasetKind, type JsonObject, type Problem, type World } from "./kind";
import { keysOf } from "./slices";

const APP_STORE_ID = APP_STORE_LISTING_URL.ios.replace(/^.*\/id/, "");
const APP_STORE_LOOKUP_URL = `https://itunes.apple.com/lookup?id=${APP_STORE_ID}&country=kr`;

type Gate = JsonObject & { minVersion: string; minOsVersion: string };

function isAbove(version: string, other: string): boolean {
  const [left, right] = [version, other].map((each) => each.split(".").map(Number)) as [number[], number[]];
  const at = left.findIndex((part, i) => part !== (right[i] ?? 0));
  return at !== -1 && (left[at] ?? 0) > (right[at] ?? 0);
}

const isRaised = (after: Gate, before: Gate | null | undefined): boolean => !before || isAbove(after.minVersion, before.minVersion);

async function appStoreRelease(world: World): Promise<{ version?: string; minimumOsVersion?: string }> {
  const { results } = (await (await world.fetch(APP_STORE_LOOKUP_URL)).json()) as { results?: Array<{ version?: string; minimumOsVersion?: string }> };
  return results?.[0] ?? {};
}

/** Only Apple tells its live version to anyone who asks; Google's has to be looked up by hand. */
async function unlikeAppStore({ verb, name, before, after }: Change<Gate>, world: World): Promise<Problem[]> {
  if (verb !== "apply" || name !== "ios" || after === null) return [];
  if (after.minVersion === before?.minVersion && after.minOsVersion === before.minOsVersion) return [];
  const { version, minimumOsVersion } = await appStoreRelease(world);
  if (version === undefined || minimumOsVersion === undefined) return [{ path: ["minVersion"], message: "the App Store names no live version to compare it with" }];
  return [
    ...(after.minVersion !== before?.minVersion && isAbove(after.minVersion, version) ? [{ path: ["minVersion"], message: `above ${version}, the version the App Store has now: everyone would be told to update to something they cannot get` }] : []),
    ...(isRaised(after, before) || after.minOsVersion !== before?.minOsVersion ? unlikeStoreSystem(after.minOsVersion, minimumOsVersion) : []),
  ];
}

function unlikeStoreSystem(minOsVersion: string, needed: string): Problem[] {
  if (isAbove(needed, minOsVersion)) return [{ path: ["minOsVersion"], message: `the version in the App Store needs iOS ${needed}: an iPhone between the two would be locked out, told to update to something it cannot install; make it ${needed}` }];
  if (isAbove(minOsVersion, needed)) return [{ path: ["minOsVersion"], message: `the version in the App Store installs from iOS ${needed} on: an iPhone between the two would never be told to update; make it ${needed}` }];
  return [];
}

function toLookUp(stored: Gate, name: string, before: Gate | null | undefined): Problem[] {
  if (before === undefined || !isRaised(stored, before)) return [];
  const release = name === "ios" ? "in App Store Connect, that the phased release has finished" : `in Play Console, that the release is at 100% and that its minimum SDK is ${stored.minOsVersion}, which Google tells nobody else`;
  return [
    { path: [], message: `before you store it, have someone who can look confirm ${release}` },
    { path: [], message: `every app below ${stored.minVersion} stops until it is updated: have them counted first in the app's analytics, by store version, since an over-the-air update lifts nobody above it` },
  ];
}

export default datasetKind<Gate>({
  kind: "app-version",
  shows: "The oldest app version that still opens on ios or android; an older one must update first",
  dataset: "app-platform-gates",
  slice: keysOf([], { names: ["ios", "android"] }),
  label: ({ minVersion }) => `${minVersion} or newer`,
  problems: unlikeAppStore,
  warnings: (stored, name, _world, before) => toLookUp(stored, name, before),
  proof: "npm run app-gate:check",
  alwaysThere: "the app asks for both platforms at every start",
});
