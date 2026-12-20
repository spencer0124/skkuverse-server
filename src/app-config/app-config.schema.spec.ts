import { appPlatformGatesFixture } from "../../__tests__/helpers/app-config/app-platform-gates";
import { appPlatformGatesDataset, storedAppPlatformGates } from "./app-config.schema";

function withGateField(platform: "ios" | "android", field: string, value: unknown): Record<string, unknown> {
  const data = appPlatformGatesFixture() as unknown as Record<string, Record<string, unknown>>;
  if (value === undefined) delete data[platform]![field];
  else data[platform]![field] = value;
  return data;
}

function pathsOf(raw: unknown): string[] {
  const result = appPlatformGatesDataset.safeParse(raw);
  return result.success ? [] : result.error.issues.map((issue) => issue.path.join("."));
}

describe("appPlatformGatesDataset", () => {
  it("passes the production gates as they are", () => {
    const parsed = appPlatformGatesDataset.parse(appPlatformGatesFixture());

    expect(parsed).toEqual({
      ios: { minVersion: "3.5.0", updateUrl: "https://apps.apple.com/app/id6446813434", minOsVersion: "16.4" },
      android: { minVersion: "3.5.0", updateUrl: "https://play.google.com/store/apps/details?id=com.zoyoong.skkubus", minOsVersion: "24" },
    });
  });

  it("parses each gate into the served key order, whatever order it was stored in", () => {
    const { ios, android } = appPlatformGatesFixture();
    const reordered = {
      android: { minOsVersion: android.minOsVersion, updateUrl: android.updateUrl, minVersion: android.minVersion },
      ios: { minOsVersion: ios.minOsVersion, minVersion: ios.minVersion, updateUrl: ios.updateUrl },
    };

    const parsed = appPlatformGatesDataset.parse(reordered);

    expect(Object.keys(parsed.ios)).toEqual(["minVersion", "updateUrl", "minOsVersion"]);
    expect(Object.keys(parsed.android)).toEqual(["minVersion", "updateUrl", "minOsVersion"]);
  });

  it.each(["ios", "android"] as const)("fails a copy without %s", (platform) => {
    const data = appPlatformGatesFixture() as unknown as Record<string, unknown>;
    delete data[platform];

    expect(pathsOf(data)).toEqual([platform]);
  });

  it.each([
    ["ios", "minVersion"],
    ["ios", "updateUrl"],
    ["ios", "minOsVersion"],
    ["android", "minVersion"],
    ["android", "updateUrl"],
    ["android", "minOsVersion"],
  ] as const)("fails a copy whose %s gate has no %s, naming it", (platform, field) => {
    expect(pathsOf(withGateField(platform, field, undefined))).toEqual([`${platform}.${field}`]);
  });

  it.each(["3.6.2", "10.0.0", "3.10.12"])("passes the minVersion %j", (minVersion) => {
    expect(pathsOf(withGateField("ios", "minVersion", minVersion))).toEqual([]);
  });

  it.each(["3.6", "3", "v3.6.2", "3.6.2-beta", "3.6.2 ", "", "3.6.x", null, 362])("fails the minVersion %j", (minVersion) => {
    expect(pathsOf(withGateField("android", "minVersion", minVersion))).toEqual(["android.minVersion"]);
  });

  it.each(["16", "16.4", "16.4.1", "15.1"])("passes the iOS minOsVersion %j", (minOsVersion) => {
    expect(pathsOf(withGateField("ios", "minOsVersion", minOsVersion))).toEqual([]);
  });

  it.each(["16.4.1.0", "v16.4", "16.", ".4", "16,4", "16.4 ", "iOS 16.4", "sixteen", 16.4])("fails the iOS minOsVersion %j", (minOsVersion) => {
    expect(pathsOf(withGateField("ios", "minOsVersion", minOsVersion))).toEqual(["ios.minOsVersion"]);
  });

  it.each(["24", "21", "35"])("passes the Android minOsVersion %j", (minOsVersion) => {
    expect(pathsOf(withGateField("android", "minOsVersion", minOsVersion))).toEqual([]);
  });

  it.each(["7.0", "API 24", "24 ", "-24", "android24", "16.4", 24])("fails the Android minOsVersion %j", (minOsVersion) => {
    expect(pathsOf(withGateField("android", "minOsVersion", minOsVersion))).toEqual(["android.minOsVersion"]);
  });

  it.each([
    "https://evil.example/app/id6446813434",
    "https://apps.apple.com.evil.example/app/id6446813434",
    "https://evil.example/apps.apple.com",
    "https://user@apps.apple.com/app/id6446813434",
    "https://apps.apple.com:8443/app/id6446813434",
    "https://apps.apple.com\\@evil.example/",
    "https:\\\\apps.apple.com/app/id6446813434",
    "https://APPS.APPLE.COM/app/id6446813434",
    "https://apps.apple.com:443/app/id6446813434",
    "https://apps.apple.com/app/id1",
    "https://apps.apple.com/app/id64468134340",
    "https://apps.apple.com/app/id6446813434?id=6446813434",
    "https://apps.apple.com/app/id6446813434?",
    "https://apps.apple.com/app/id6446813434#id6446813434",
    "https://apps.apple.com/kr/app/id6446813434",
    "https://play.google.com/store/apps/details?id=com.zoyoong.skkubus",
  ])("refuses the iOS updateUrl %j, which is not this app's App Store listing", (updateUrl) => {
    const raw = withGateField("ios", "updateUrl", updateUrl);

    const paths = pathsOf(raw);

    expect(paths).toEqual(["ios.updateUrl"]);
  });

  it.each([
    "https://evil.example/store/apps/details?id=com.zoyoong.skkubus",
    "https://play.google.com/store/apps/details?id=com.example.other",
    "https://play.google.com/store/apps/details?id=com.zoyoong.skkubus.evil",
    "https://play.google.com/store/apps/details?id=com.zoyoong.skkubus&id=com.example.other",
    "https://play.google.com/store/apps/details?id=com.example.other&id=com.zoyoong.skkubus",
    "https://play.google.com/store/apps/details#id=com.zoyoong.skkubus",
    "https://play.google.com/store/apps/details?id=com.example.other#id=com.zoyoong.skkubus",
    "https://play.google.com/store/apps/details?id=com.zoyoong.skkubus&hl=ko",
    "https://play.google.com/store/apps/details?id=com.zoyoong.skkubus#x",
    "https://play.google.com/store/apps/dev?id=com.zoyoong.skkubus",
    "https://play.google.com/store/apps/details/?id=com.zoyoong.skkubus",
    "https://play.google.com/store/apps/details",
    "https://apps.apple.com/app/id6446813434",
  ])("refuses the Android updateUrl %j, which is not this app's Play listing", (updateUrl) => {
    expect(pathsOf(withGateField("android", "updateUrl", updateUrl))).toEqual(["android.updateUrl"]);
  });

  it("refuses a foreign Android updateUrl, and takes the Play Store one", () => {
    const foreign = withGateField("android", "updateUrl", "https://evil.example/store/apps/details?id=com.zoyoong.skkubus");
    const playStore = withGateField("android", "updateUrl", "https://play.google.com/store/apps/details?id=com.zoyoong.skkubus");

    const [foreignPaths, playStorePaths] = [pathsOf(foreign), pathsOf(playStore)];

    expect(foreignPaths).toEqual(["android.updateUrl"]);
    expect(playStorePaths).toEqual([]);
  });

  it.each(["http://apps.apple.com/app/id6446813434", "apps.apple.com/app/id6446813434", "", null])("fails the updateUrl %j", (updateUrl) => {
    expect(pathsOf(withGateField("ios", "updateUrl", updateUrl))).toEqual(["ios.updateUrl"]);
  });

  it("fails a key a gate does not hold, naming its gate", () => {
    expect(pathsOf(withGateField("ios", "minVerison", "3.6.2"))).toEqual(["ios"]);
  });

  it("fails a platform the dataset does not hold", () => {
    const data = { ...appPlatformGatesFixture(), web: appPlatformGatesFixture().ios };

    expect(pathsOf(data)).toEqual([""]);
  });
});

describe("storedAppPlatformGates", () => {
  it("passes a stored document's revision and data", () => {
    const parsed = storedAppPlatformGates.parse({ revision: 3, data: appPlatformGatesFixture() });

    expect(parsed).toEqual({ revision: 3, data: appPlatformGatesFixture() });
  });

  it.each([["revision"], ["data"]])("fails a document without %s", (field) => {
    const doc: Record<string, unknown> = { revision: 3, data: appPlatformGatesFixture() };
    delete doc[field];

    const result = storedAppPlatformGates.safeParse(doc);

    expect(result.success).toBe(false);
    expect(result.error!.issues.map((issue) => issue.path)).toEqual([[field]]);
  });
});
