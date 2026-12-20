import { z } from "zod";
import { ANDROID_API_LEVEL_PATTERN, APP_VERSION_PATTERN, IOS_VERSION_PATTERN } from "./app-config.constants";

/** WHY: the force-update floor: a version below `minVersion` must update. */
const platformGate = (osVersionPattern: RegExp) =>
  z.object({
    minVersion: z.string().regex(APP_VERSION_PATTERN),
    updateUrl: z.string().nullable(),
    /**
     * WHY: the lowest OS that can install the store build meeting `minVersion` (iOS a version, Android an API
     * level); below it the gate lets the user through. Optional for a reader: a body cached before it was served has none.
     */
    minOsVersion: z.string().regex(osVersionPattern).optional(),
  });

export const appClientConfig = z.object({
  ios: platformGate(IOS_VERSION_PATTERN),
  android: platformGate(ANDROID_API_LEVEL_PATTERN),
  webview: z.object({ bridgeOrigins: z.array(z.string()) }),
  web: z.object({ origin: z.string() }),
  /** WHY: keyed by origin, so the keys are data, not fields. */
  miniapps: z.object({ origins: z.record(z.string(), z.string()) }),
  /** WHY: optional for a reader: a body cached before the key was served has none, which means no hosted game. */
  games: z.object({ origins: z.record(z.string(), z.string()) }).optional(),
});

export type AppClientConfig = z.input<typeof appClientConfig>;
