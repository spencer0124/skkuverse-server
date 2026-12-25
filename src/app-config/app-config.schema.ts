import { z } from "zod";
import { ANDROID_API_LEVEL_PATTERN, APP_VERSION_PATTERN, IOS_VERSION_PATTERN } from "./app-config.constants";
import type { AppPlatformGates, StoredAppPlatformGates } from "./app-config.document";
import { isOwnStoreListing } from "./app-config.rules";
import { appClientConfig } from "./app-config.wire";

type GatePlatform = "ios" | "android";

const storeUpdateUrl = (platform: GatePlatform) => z.string().refine((value) => isOwnStoreListing(platform, value));

const storedPlatformGate = (osVersionPattern: RegExp, updateUrl: z.ZodType<string | null>) =>
  z.strictObject({
    ...appClientConfig.shape.ios.shape,
    minVersion: z.string().regex(APP_VERSION_PATTERN).describe("Every older version must update at its next start; raise it only once the store release is live for everyone: a phased App Store release has finished, Google Play is at 100%"),
    updateUrl: updateUrl.describe("The app's own store page; leave it as it is"),
    minOsVersion: z.string().regex(osVersionPattern).describe("The oldest system the store release installs on (iOS version, Android API level); a phone below it is let through"),
  });

const platformGatesDataset = (updateUrl: (platform: GatePlatform) => z.ZodType<string | null>) =>
  z.strictObject({
    ios: storedPlatformGate(IOS_VERSION_PATTERN, updateUrl("ios")),
    android: storedPlatformGate(ANDROID_API_LEVEL_PATTERN, updateUrl("android")),
  }) satisfies z.ZodType<AppPlatformGates>;

export const appPlatformGatesDataset = platformGatesDataset(storeUpdateUrl);

export const storedAppPlatformGates = z.object({
  revision: z.int().positive(),
  data: platformGatesDataset((platform) => storeUpdateUrl(platform).nullable().catch(null)),
}) satisfies z.ZodType<StoredAppPlatformGates>;
