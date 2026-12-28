import { z } from "zod";
import { isHex6 } from "../../infra/color";
import { isRecord } from "../../shared/object.util";
import { KST_TIME_ZONE } from "../../shared/time-zone.constants";
import { BASE_LAYERS, LOCATION_ACCURACIES } from "../map.constants";
import type { DailyWindow } from "../map.types";
import type { StoredLayerSets } from "./map-layer-set.document";
import { BASE_CHIPS, HHMM_RE } from "./map-layer-set.constants";
import { eventChipSpecs, eventLayerSpecs } from "./map-layer-set.mapper";
import { chipLabelIssue, crossReferenceIssue, listSortIssue, optionIssues, validateChipSpecs } from "./map-layer-set.rules";
import type { CheckedLayerSets, ConfigIssue } from "./map-layer-set.types";

const text = z.string().regex(/\S/);

function absentWhenNull<T extends z.ZodType>(schema: T): z.ZodPreprocess<z.ZodOptional<T>, unknown> {
  return z.preprocess((v) => v ?? undefined, schema.optional());
}

function defaulted<T extends z.ZodType, const F>(
  schema: T,
  fallback: F,
): z.ZodPipe<z.ZodOptional<z.ZodNullable<T>>, z.ZodTransform<z.output<T> | F, z.output<T> | null | undefined>> {
  return schema.nullish().transform((v): z.output<T> | F => v ?? fallback);
}

function addConfigIssue(ctx: z.RefinementCtx, found: ConfigIssue | null): void {
  if (found) ctx.addIssue({ code: "custom", path: [...found[0]], message: found[1] });
}

export const i18nTextFile = z
  .object({ ko: text, en: text.nullish(), zh: text.nullish() })
  .transform(({ ko, en, zh }) => ({ ko, ...(en == null ? {} : { en }), ...(zh == null ? {} : { zh }) }));

export const mapCamera = z
  .object({
    lat: z.number().describe("The middle of the view"),
    lng: z.number().describe("The middle of the view"),
    zoom: z.number().describe("Higher is closer; the app draws about half a step closer than a web map does, so set it from a screenshot"),
    tilt: z.number().describe("Degrees; 0 looks straight down"),
    bearing: z.number().describe("Degrees the map is turned"),
    durationMs: z.number().describe("How long the camera takes to get there"),
  })
  .superRefine(({ lat, lng }, ctx) => {
    if (Math.abs(lat) > 90) addConfigIssue(ctx, [["lat"], `${lat} is outside ±90 — lat and lng may be swapped`]);
    if (Math.abs(lng) > 180) addConfigIssue(ctx, [["lng"], `${lng} is outside ±180`]);
  });

const ALWAYS = 'a layer that is on all day is {"kind":"always"}';
const hhmm = text.regex(HHMM_RE, {
  error: (iss) => `"${String(iss.input)}" must be "HH:MM" on a 24-hour clock — midnight is "00:00", never "24:00"`,
});
const dailyWindow = z.object({ start: hhmm.describe("On from, as 18:00, every day"), end: hhmm.describe("Off from, as 04:00; it may be the next morning") }).refine((w) => w.start !== w.end, {
  path: [],
  error: (iss) => `has equal bounds "${(iss.input as DailyWindow).start}" — ${ALWAYS}`,
});
const fixed = (kind: "always" | "never") =>
  z.object({ kind: z.literal(kind), windows: z.undefined({ error: `is read only on kind "scheduled", and this layer is "${kind}"` }).optional() });
const windows = z.array(dailyWindow).min(1, `must not be empty — ${ALWAYS}`).refine((all): all is [DailyWindow, ...DailyWindow[]] => all.length > 0);
const visibility = z.discriminatedUnion("kind", [fixed("always"), fixed("never"), z.object({ kind: z.literal("scheduled"), windows })]);

const layer = z.object({
  color: text.refine(isHex6, 'must be a 6-digit hex colour without "#"').describe("Six hex digits without #: the tint of its pins, the line and the fill of its shapes"),
  id: text.describe("Starts with the festival, as eskara26_bar: the app remembers by it what a rider switched off"),
  label: i18nTextFile.describe("Its name in the layer menu, and on a chip of this layer alone"),
  defaultVisibleWhen: defaulted(visibility, { kind: "always" } as const).describe("When it is on by itself: always, never (until a rider or a chip switches it on) or scheduled by the clock; not worked out from the places' hours. Layers that take turns should meet and cover the day"),
  markerStyle: defaulted(z.enum(["placeDot", "textLabel"]), "placeDot").describe("textLabel draws only the name, as for a zone's caption"),
});

const sort = z
  .object({ key: z.enum(["order", "title"]).describe("By each place's order, or by its name"), scopeFacetId: text.nullable().optional().describe("The day facet's id when each day has an order of its own; null for one order") })
  .superRefine((raw, ctx) => addConfigIssue(ctx, listSortIssue(raw)))
  .transform(({ key, scopeFacetId = null }) => (key === "title" ? { key, scopeFacetId: null } : { key, scopeFacetId }));
const list = z.object({ facetIds: z.array(text).describe("The facets it can be filtered by"), sort });
const chip = z
  .object({ layerIds: z.array(text).min(1, "must not be empty").describe("The layers a tap leaves on"), id: text.describe("Starts with the festival, as eskara26_view_bar"), emoji: text.describe("Before its name"), label: absentWhenNull(i18nTextFile).describe("Only for a chip of several layers; one layer lends its own name") })
  .extend({ camera: absentWhenNull(mapCamera).describe("Where a tap moves the map; the festival's own view when left out"), list: absentWhenNull(list).describe("The list of places a tap opens; none when left out") })
  .superRefine((raw, ctx) => addConfigIssue(ctx, chipLabelIssue(raw.layerIds.length, raw.label !== undefined)));

export function toOptionWindow(from: unknown, until: unknown): { from: Date; until: Date } | null {
  return typeof from === "string" && typeof until === "string" ? { from: new Date(from), until: new Date(until) } : null;
}

const option = z.object({
  id: text.describe("As day1 or council; places name it, and no other option of the festival has it"),
  label: i18nTextFile.describe("On the tab or in the filter"),
  from: z.unknown().optional().describe("For a day: its start, as 2027-05-20T06:00:00+09:00; a place is on the day its hours start in"),
  until: z.unknown().optional().describe("For a day: its end, usually 06:00 of the next date"),
});
const facet = z
  .object({ source: z.enum(["hours", "tag"]).describe("hours: days, worked out from each place's hours; tag: options each place names"), options: z.array(option).min(1, "must not be empty"), id: text.describe("As day or org"), label: i18nTextFile.describe("The filter's name") })
  .extend({ select: z.enum(["required", "optional"]).describe("required always has one option chosen, as day tabs do") })
  .superRefine((raw, ctx) => optionIssues(raw.source, raw.options).forEach((found) => addConfigIssue(ctx, found)))
  .transform(({ options, ...head }) => ({ ...head, options: options.map(({ from, until, ...o }) => ({ ...o, window: toOptionWindow(from, until) })) }));

const presentation = z.object({
  layerId: text.describe("The layer its places are drawn on"),
  pinPriority: z.number().describe("Which pin wins a shared point, highest first, among places that are both open or both closed"),
  interactive: defaulted(z.boolean(), true).describe("false for a backdrop, such as a closed area: drawn, but no tap"),
  tapChip: defaulted(text, null).describe("A chip's id: a tap runs that chip in place of a sheet, for a shape that stands for a whole list"),
  locationAccuracy: defaulted(z.enum(LOCATION_ACCURACIES), "exact").describe("area when the pins name only the area, because the spots are not fixed"),
});

const itemDefaults = z.object({ byCategory: z.record(z.string(), presentation).describe("What each category of place is on the map"), fallback: presentation.describe("For a place whose category is missing here") });
export const layerSetFile = z
  .object({ camera: mapCamera.describe("Where the map goes when the festival's first chip is tapped"), layers: z.array(layer), chips: z.array(chip), facets: z.array(facet), itemDefaults })
  .extend({
    layerSetId: text.describe("The festival's id, as spring-2027"),
    campus: z.enum(["hssc", "nsc"]).describe("Where it is: hssc for Seoul, nsc for Suwon"),
    name: i18nTextFile.describe("On the first chip, which shows the whole festival again"),
    emoji: text.describe("On the first chip"),
    timezone: z.enum([KST_TIME_ZONE]),
  });

export type LayerSet = z.output<typeof layerSetFile>;
export type EventFacetDef = LayerSet["facets"][number];
export type EventListSort = z.output<typeof sort>;
export type ItemPresentation = z.output<typeof presentation>;

export const checkedLayerSet = layerSetFile.superRefine((set, ctx) => {
  const reference = crossReferenceIssue(set);
  if (reference !== null) return addConfigIssue(ctx, [[], reference]);
  const chipErrors = validateChipSpecs([...BASE_CHIPS, ...eventChipSpecs(set)], [...BASE_LAYERS, ...eventLayerSpecs(set)]);
  chipErrors.forEach((error) => addConfigIssue(ctx, [["chips"], error]));
});

function repeatIssue(ids: ReadonlyArray<unknown>, index: number): ConfigIssue | null {
  const first = ids.indexOf(ids[index]);
  return first < index ? [["layerSetId"], `repeats the layer set "${String(ids[index])}" of layerSets[${first}]`] : null;
}

export const layerSetsDataset = z.object({ layerSets: z.array(checkedLayerSet) }).superRefine(({ layerSets }, ctx) => {
  const ids = layerSets.map((set) => set.layerSetId);
  ids.forEach((_, index) => {
    const found = repeatIssue(ids, index);
    if (found) addConfigIssue(ctx, [["layerSets", index, ...found[0]], found[1]]);
  });
});

function toCheckedLayerSets(sets: readonly unknown[]): CheckedLayerSets {
  const ids = sets.map((set) => (isRecord(set) && typeof set.layerSetId === "string" ? set.layerSetId : null));
  const checked: CheckedLayerSets = { layerSets: [], rejected: [] };
  sets.forEach((set, index) => {
    const parsed = checkedLayerSet.safeParse(set);
    const repeat = ids[index] === null ? null : repeatIssue(ids, index);
    const issues = parsed.success ? [] : parsed.error.issues.map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`);
    if (repeat) issues.push(`${repeat[0].join(".")}: ${repeat[1]}`);
    if (parsed.success && issues.length === 0) checked.layerSets.push(Object.freeze(parsed.data));
    else checked.rejected.push({ index, layerSetId: ids[index] ?? null, issues });
  });
  return checked;
}

export const storedLayerSets = z.object({
  revision: z.int().positive(),
  data: z.object({ layerSets: z.array(z.unknown()) }).transform(({ layerSets }) => toCheckedLayerSets(layerSets)),
}) satisfies z.ZodType<StoredLayerSets>;
