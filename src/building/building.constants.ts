import type { Campus } from "./building.types";

export const CAMPUSES = ["hssc", "nsc"] as const;

export const BUILDING_TYPES = ["building", "facility"] as const;

export const FACILITY_KINDS = ["printer", "cafe", "convenienceStore", "store", "atm", "vendingMachine", "aed", "other"] as const;

export const BUILDING_CACHE_TTL_MS = 5 * 60 * 1000;

export const BUILDING_CACHE_CONTROL = `private, max-age=${BUILDING_CACHE_TTL_MS / 1000}`;

export const BUILD_NO_PREFIX_BY_CAMPUS: Readonly<Record<Campus, string>> = { hssc: "1", nsc: "2" };
