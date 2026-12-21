import { z } from "zod";
import { hasAnyText } from "../infra/i18n";
import type { I18n } from "../infra/types";
import { campus } from "../shared/campus.wire";
import type { OverlayGeometry } from "../shared/geojson.types";
import { isDrawableGeometry } from "../shared/geojson.util";
import type { LiveActivation, OverlayPlaceDoc, PlaceAction, SheetPlaceDoc } from "./map.document";

const isPresent = (value: unknown): boolean => value !== null && value !== undefined;

const storedI18n = z.looseObject({ ko: z.string(), en: z.string().optional(), zh: z.string().optional() });

const renderable = {
  title: z.custom<I18n>((title) => hasAnyText(title as I18n | null)),
  location: z.custom<OverlayGeometry>(isDrawableGeometry),
  hours: z.array(z.looseObject({ startAt: z.date(), endAt: z.date().nullable(), label: storedI18n.nullish() })),
};

const drawnField = z.looseObject({ label: z.custom<I18n>(isPresent), value: z.custom<I18n>(isPresent) });

export const overlayPlaceDoc = z.looseObject({
  ...renderable,
  _id: z.string(),
  campus,
  category: z.string(),
  subtitle: storedI18n.nullish(),
  fields: z.array(drawnField),
  actions: z.array(z.custom<PlaceAction>(isPresent)),
  order: z.number(),
  facets: z.record(z.string(), z.array(z.string())).optional(),
  orderByOption: z.record(z.string(), z.number()).optional(),
}) satisfies z.ZodType<OverlayPlaceDoc>;

export const sheetPlaceDoc = z.looseObject({
  ...renderable,
  _id: z.string(),
  category: z.string(),
  fields: z.array(z.unknown()),
  actions: z.array(z.unknown()),
  detail: z.unknown().optional(),
}) satisfies z.ZodType<SheetPlaceDoc>;

export const liveActivation = z.object({ _id: z.string(), activeUntil: z.date().nullish().transform((until) => until ?? null) }) satisfies z.ZodType<LiveActivation>;
