import { z } from "zod";
import type { OverlayGeometry } from "../shared/geojson.types";
import { isDrawableGeometry } from "../shared/geojson.util";
import type { BuildingDoc, CafeteriaDoc, CampusShapeDoc, FacilityDoc, SpaceDoc } from "./building.document";
import { CAMPUSES } from "./building.constants";
import { withDisplayNo } from "./building.mapper";
import { isBuildNo, isConspaceCd, isSkkuId, isSpaceCd } from "./building.rules";
import { buildingCard } from "./building.wire";

const INVALID_CAMPUS_MESSAGE = "campus must be 'hssc' or 'nsc'";

const campus = z.enum(CAMPUSES, { error: INVALID_CAMPUS_MESSAGE });

export const campusFilter = z.preprocess((v) => (v === "" ? undefined : v), campus.optional());

const bilingual = z.object({ ko: z.string(), en: z.string() });

const skkuId = z.number().refine(isSkkuId);

const buildNo = z.string().refine(isBuildNo);

const spaceCd = z.string().refine(isSpaceCd);

const conspaceCd = z.string().refine(isConspaceCd);

export const campusShapeDoc = z.object({
  _id: z.string(),
  campus,
  layerId: z.string(),
  geometry: z.custom<OverlayGeometry>(isDrawableGeometry),
  title: bilingual,
  subtitle: bilingual.nullish(),
  skkuId: skkuId.nullable(),
  order: z.number(),
}) satisfies z.ZodType<CampusShapeDoc>;

export const cafeteriaDoc = z.object({
  _id: conspaceCd,
  kind: z.literal("cafeteria"),
  campus,
  name: bilingual,
  buildNo,
  buildingName: bilingual,
  floor: bilingual.nullable(),
  floorCode: z.string().nullable(),
  spaceCd: spaceCd.nullable(),
  location: buildingCard.shape.location.nullable(),
}) satisfies z.ZodType<Omit<CafeteriaDoc, "syncedAt">>;

export const facilityDoc = z.object({
  _id: z.string().min(1),
  kind: z.literal("facility"),
  buildNo: buildNo.nullable(),
  name: bilingual,
  category: bilingual,
  floor: bilingual.nullable().default(null),
  spaceCd: spaceCd.nullable(),
  keywords: z.array(z.string()),
}) satisfies z.ZodType<FacilityDoc>;

export const storedBuilding = buildingCard.omit({ campusLabel: true, displayNo: true }).extend({
  _id: skkuId,
  buildNo: buildNo.nullable(),
  skkuCreatedAt: z.string().nullable(),
  skkuUpdatedAt: z.string().nullable(),
  updatedAt: z.date().optional(),
});

export const buildingDoc = storedBuilding.transform(withDisplayNo) satisfies z.ZodType<BuildingDoc>;

export const storedSpace = z.object({
  spaceCd: spaceCd.nullable(),
  buildNo,
  campus,
  floor: bilingual,
  name: bilingual,
  buildingName: bilingual.optional(),
  conspaceCd: z.string().nullable(),
}) satisfies z.ZodType<Omit<SpaceDoc, "_id" | "sources" | "syncedAt">>;
