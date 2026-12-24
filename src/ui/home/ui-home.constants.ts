export const MIN_MINIAPP_FEED_LIMIT = 1;
export const MAX_MINIAPP_FEED_LIMIT = 10;
export const DEFAULT_MINIAPP_FEED_LIMIT = 3;

// Raised only on a breaking change. A new section type or tile kind is not one: installed apps skip what they do not know.
export const HOME_LAYOUT_VERSION = 1;

export const HOME_LAYOUT_DATASET = "home-layout";

export const HOME_LAYOUT_LOG_INTERVAL_MS = 60_000;

export const BUNDLED_GAME_IDS: readonly string[] = Object.freeze(["wave-run", "subway-typing", "apple-game", "suika-game"]);
