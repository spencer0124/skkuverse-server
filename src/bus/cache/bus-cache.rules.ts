import { BUS_CACHE_KEY_TTL_SECONDS } from "./bus-cache.constants";

export function isKeyExpired(updatedAt: Date, now: Date): boolean {
  return now.getTime() - updatedAt.getTime() > BUS_CACHE_KEY_TTL_SECONDS * 1000;
}
