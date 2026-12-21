import { FEED_CACHE_TTL_MS } from "../miniapps.constants";

export const REGISTRY_CACHE_CONTROL = "public, max-age=300";

export const FEED_CACHE_CONTROL = `private, max-age=${FEED_CACHE_TTL_MS / 1_000}`;
