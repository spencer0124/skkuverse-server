import type { BuildingDoc, CafeteriaDoc, ConnectionDoc, FacilityDoc, SpaceDoc } from "../building.document";

export type ConnectionEnds = Pick<ConnectionDoc, "a" | "b">;

export type FloorSpaceDoc = Pick<SpaceDoc, "spaceCd" | "name" | "floor" | "conspaceCd">;

export type CafeteriaSummary = Pick<CafeteriaDoc, "_id" | "name" | "floor" | "spaceCd">;

export type FacilitySummary = Pick<FacilityDoc, "_id" | "name" | "category" | "floor" | "spaceCd">;

export type BuildingLabel = Pick<BuildingDoc, "_id" | "buildNo" | "displayNo" | "name">;
