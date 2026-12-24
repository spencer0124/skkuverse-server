import { kindWorld, said } from "../../__tests__/helpers/cli/kind-world";
import appVersion from "./app-version";
import type { DatasetKind, JsonObject } from "./kind";

const kind = appVersion as unknown as Required<DatasetKind<JsonObject>>;
const LOOKUP = "https://itunes.apple.com/lookup?id=6446813434&country=kr";
const gate = (minVersion: string, minOsVersion = "16.4"): JsonObject => ({ minVersion, minOsVersion, updateUrl: "https://apps.apple.com/app/id6446813434" });
const STORED = gate("3.6.2");
const inStore = (version: string, minimumOsVersion: string) => kindWorld({ answers: { [LOOKUP]: { results: [{ version, minimumOsVersion }] } } });

const refusals = (after: JsonObject, world = inStore("3.7.0", "16.4"), name = "ios") => Promise.resolve(kind.problems({ verb: "apply", name, before: STORED, after }, world)).then(said);

describe("app-version", () => {
  it("takes a version the App Store has, with the system it needs", async () => {
    expect(await refusals(gate("3.7.0"))).toEqual([]);
    expect(await refusals(gate("3.8.0"))).toEqual([expect.stringMatching(/^minVersion: above 3\.7\.0/)]);
  });

  it("refuses an iOS system other than the one the App Store's version needs, also when only the version rises", async () => {
    expect(await refusals(gate("3.7.0"), inStore("3.7.0", "17.0"))).toEqual([expect.stringMatching(/^minOsVersion: .*needs iOS 17\.0: .*locked out/)]);
    expect(await refusals(gate("3.6.2", "18.0"))).toEqual([expect.stringMatching(/^minOsVersion: .*installs from iOS 16\.4 on: .*never be told/)]);
  });

  it("lets the version down again whatever the store says, and asks nobody about android", async () => {
    expect(await refusals(gate("3.6.0"), inStore("3.7.0", "17.0"))).toEqual([]);
    expect(await refusals(gate("9.9.9", "35"), kindWorld(), "android")).toEqual([]);
  });

  it("says what to look up by hand when the version rises, and only then", async () => {
    const told = async (name: string, after: JsonObject, before?: JsonObject | null) => said(await kind.warnings(after, name, kindWorld(), before));

    expect(await told("ios", gate("3.7.0"), STORED)).toEqual([expect.stringContaining("phased release has finished"), expect.stringContaining("have them counted first")]);
    expect(await told("android", gate("3.7.0", "24"), STORED)).toEqual([expect.stringMatching(/100% and that its minimum SDK is 24/), expect.stringContaining("every app below 3.7.0")]);
    expect([await told("ios", gate("3.6.0"), STORED), await told("ios", STORED)]).toEqual([[], []]);
  });
});
