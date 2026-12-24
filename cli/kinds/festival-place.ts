import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import { isMediaUrl } from "../../src/infra/media-url";
import { PLACE_KINDS } from "../../src/map/map.constants";
import type { MapPlaceDoc, PlaceDetailDoc } from "../../src/map/map.document";
import { overlayPlaceDoc } from "../../src/map/map.schema";
import { isInstagramPostUrl, isInstagramProfileUrl } from "../../src/map/event-details/map-event-details.rules";
import { campus } from "../../src/shared/campus.wire";
import type { Position } from "../../src/shared/geojson.types";
import { linkActionType } from "../../src/shared/link-action.wire";
import { isAbsoluteHttpsUrl } from "../../src/shared/link-target.util";
import { latitude, longitude, pastedGeometry } from "./festival-geometry";
import { instantText, toSeoulText } from "./seoul-time";

const shownText = z.string().regex(/\S/, "must not be blank");
const spoken = z.strictObject({ ko: shownText, en: shownText.optional(), zh: shownText.optional() });
const uniqueId = shownText.describe("Its name inside the place, used once");

const heading = { id: uniqueId, title: spoken.optional().describe("The block's heading") };
const some = <T extends z.ZodType>(entry: T): z.ZodArray<T> => z.array(entry).min(1, "must not be empty");

const block = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("text"), ...heading, body: spoken.describe("For type text: the paragraph") }),
  z.strictObject({
    type: z.literal("list"),
    ...heading,
    items: some(
      z.strictObject({
        emoji: shownText.optional().describe("Drawn as a tile; ✨ when left out or when the app's emoji font lacks it"),
        title: spoken.describe("The dish or the activity"),
        description: spoken.optional().describe("A line under it"),
      }),
    ).describe("For type list: its entries; for type notice: its sentences"),
  }),
  z.strictObject({
    type: z.literal("table"),
    ...heading,
    rows: some(z.strictObject({ label: spoken.describe("Left, such as the dish"), value: spoken.describe("Right, such as the price") })).describe("For type table; the place's first table also shows in the collapsed card"),
  }),
  z.strictObject({
    type: z.literal("image"),
    ...heading,
    url: z
      .string()
      .refine(isMediaUrl, "must be a picture on https://media.skkuverse.com/")
      .describe("For type image: a picture on media.skkuverse.com, uploaded first under a key of its own, <festival>/<purpose>/<place id>/<nn>-<first 8 hex of its sha256>.jpg; the place's first one is the sheet's big picture"),
    caption: spoken.optional().describe("Under the picture"),
  }),
  z.strictObject({ type: z.literal("notice"), ...heading, items: some(spoken) }),
]);

const sheetAction = z.discriminatedUnion("type", [
  z.strictObject({
    type: z.literal("instagram"),
    id: uniqueId,
    label: spoken.describe("What the button says"),
    profileUrl: z.string().refine(isInstagramProfileUrl, "must be https://www.instagram.com/<name>/, without share tokens").describe("For type instagram: the account's page"),
    postUrl: z.string().refine(isInstagramPostUrl, "must be https://www.instagram.com/p/<code> or /reel/<code>").optional().describe("For type instagram: one post, shown instead of the account"),
  }),
  z.strictObject({ type: z.literal("link"), id: uniqueId, label: spoken, url: z.string().refine(isAbsoluteHttpsUrl, "must be a full https:// address").describe("For type link: the page it opens") }),
]);

const repeated = (ids: readonly string[]): number[] => ids.flatMap((id, i) => (ids.indexOf(id) === i ? [] : [i]));

function refuseRepeats(field: string, entries: ReadonlyArray<{ id: string }>, ctx: z.RefinementCtx): void {
  repeated(entries.map(({ id }) => id)).forEach((at) => ctx.addIssue({ code: "custom", path: [field, at, "id"], message: `"${entries[at]?.id}" is used twice` }));
}

const detail = z
  .strictObject({
    kind: z.enum(PLACE_KINDS).describe("What the sheet is about"),
    org: spoken.optional().describe("Who runs it; the sheet shows it in place of the subtitle"),
    isUnion: z.literal(true).optional().describe("true when two groups run it together"),
    locationLabel: spoken.optional().describe("Where it stands, in words, such as a plot number"),
    actions: z.array(sheetAction).optional().describe("The sheet's buttons, each of type instagram or link; at most one instagram"),
    blocks: z.array(block).optional().describe("The sheet's body, from top to bottom; each of type text, list, table, image or notice"),
  })
  .superRefine(({ actions = [], blocks = [] }, ctx) => {
    refuseRepeats("actions", actions, ctx);
    refuseRepeats("blocks", blocks, ctx);
    if (actions.filter(({ type }) => type === "instagram").length > 1) ctx.addIssue({ code: "custom", path: ["actions"], message: "the sheet shows only one instagram button" });
  });

const PLACE_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const DAY_IN_ID = /(?:^|-)d\d+(?:-|$)/;

const place = z
  .strictObject({
    id: z
      .string()
      .regex(PLACE_ID, "must be small letters, digits and single hyphens")
      .refine((id) => !DAY_IN_ID.test(id), "names a day: a place open on two days is one place with two hours")
      .describe("Named for who is there, not for the plot or the day; it stays when the name is corrected, because links and picture keys hold it"),
    category: shownText.describe("One of the categories of festival/<id>, which gives it its layer, its rank and what a tap does; a new one goes there first"),
    title: spoken.describe("The pin's name, without emoji: the app draws them as boxes"),
    subtitle: spoken.optional().describe("One short line under the name, about 12 characters"),
    lat: latitude.optional().describe("With lng: where the pin stands, as measured, at full precision"),
    lng: longitude.optional().describe("With lat"),
    geometry: pastedGeometry.optional().describe("In place of lat and lng, for an area or a line: the `geometry` object of a GeoJSON export, a Polygon or a LineString, pasted as it is"),
    hours: z
      .array(
        z.strictObject({
          startAt: instantText.describe("Opens, as 2027-05-20T18:00:00+09:00; it decides the day tab"),
          endAt: instantText.nullable().describe("Closes; midnight is 00:00 of the next date; null while the end is not announced"),
          label: spoken.optional().describe("What this stretch is, when a place has several kinds"),
        }),
      )
      .describe("Every stretch it is open, one or more a day; [] means always open"),
    order: z.number().describe("Its place in lists, lowest first; also decides between two pins on one point"),
    orderByOption: z.record(z.string(), z.number()).optional().describe("Its place in the list of one day, by the day's id, where each day has an order of its own"),
    facets: z.record(z.string(), some(shownText)).optional().describe("The filter options it answers to, by the tag facet's id, as {\"org\": [\"council\"]}; days come from its hours"),
    fields: z.array(z.strictObject({ label: spoken.describe("Left"), value: spoken.describe("Right") })).optional().describe("Lines of its card, for a place without a detail"),
    actions: z
      .array(
        z.strictObject({
          id: uniqueId,
          label: spoken.describe("What the button says"),
          actionType: linkActionType.describe("What it opens"),
          actionValue: shownText.describe("<mini app id>/<page> for miniapp, a path on our web such as /eskara/entry for webview, a path in the app for route, an https address for external"),
          style: z.enum(["primary", "secondary"]).optional().describe("How strong the button looks"),
        }),
      )
      .optional()
      .describe("Buttons of its card"),
    detail: detail.optional().describe("The sheet a tap opens; only for a category that can be tapped"),
  })
  .superRefine(({ lat, lng, geometry, hours, actions = [] }, ctx) => {
    const isPin = lat !== undefined || lng !== undefined;
    if (isPin && geometry !== undefined) ctx.addIssue({ code: "custom", path: ["geometry"], message: "a place has one position: lat and lng, or geometry" });
    if (geometry === undefined && lat === undefined) ctx.addIssue({ code: "custom", path: ["lat"], message: "is missing: a pin has lat and lng, an area or a line has geometry" });
    if (geometry === undefined && lng === undefined) ctx.addIssue({ code: "custom", path: ["lng"], message: "is missing: a pin has lat and lng, an area or a line has geometry" });
    refuseRepeats("actions", actions, ctx);
    hours.forEach(({ startAt, endAt }, i) => {
      if (endAt !== null && Date.parse(endAt) <= Date.parse(startAt)) ctx.addIssue({ code: "custom", path: ["hours", i, "endAt"], message: "is not after startAt; a night that ends after midnight ends on the next date" });
    });
  });

export const sheetFields = z
  .strictObject({
    campus: campus.describe("Where the festival is: hssc for Seoul, nsc for Suwon"),
    places: some(place).describe("Every place of the festival; one left out of the file is deleted"),
  })
  .superRefine(({ places }, ctx) => refuseRepeats("places", places, ctx));

export type Sheet = z.output<typeof sheetFields>;
export type SheetPlace = Sheet["places"][number];
type SheetDetail = NonNullable<SheetPlace["detail"]>;
type SheetBlock = NonNullable<SheetDetail["blocks"]>[number];

const isEmpty = (value: unknown): boolean => value === null || value === false || (typeof value === "object" && Object.keys(value as object).length === 0);

/** The file leaves out what a document says with null, false or an empty list. */
const stated = (value: object): object => Object.fromEntries(Object.entries(value).filter(([, field]) => !isEmpty(field)));

const statedDeep = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(statedDeep);
  return value !== null && typeof value === "object" ? stated(Object.fromEntries(Object.entries(value).map(([key, child]) => [key, statedDeep(child)]))) : value;
};

const idPrefix = (festival: string): string => `${festival}-`;

function toPlace(document: MapPlaceDoc, festival: string): SheetPlace {
  const { _id, location, hours, category, title, subtitle, order, orderByOption, facets, fields, actions, detail: sheet } = document;
  const id = _id.startsWith(idPrefix(festival)) ? _id.slice(idPrefix(festival).length) : _id;
  if (!overlayPlaceDoc.safeParse(document).success) return { id, title } as SheetPlace;
  const at = location.type === "Point" ? { lat: location.coordinates[1], lng: location.coordinates[0] } : { geometry: location };
  return {
    id,
    category,
    title,
    ...stated({ subtitle }),
    ...at,
    hours: hours.map(({ startAt, endAt, label }) => ({ startAt: toSeoulText(startAt), endAt: endAt && toSeoulText(endAt), ...stated({ label }) })),
    order,
    ...stated({ orderByOption, facets, fields, actions, detail: statedDeep(sheet ?? null) }),
  } as SheetPlace;
}

function toBlockDocument(shown: SheetBlock): PlaceDetailDoc["blocks"][number] {
  const { title = null } = shown;
  if (shown.type === "image") return { ...shown, title, caption: shown.caption ?? null };
  if (shown.type === "list") return { ...shown, title, items: shown.items.map(({ emoji = null, title: name, description = null }) => ({ emoji, title: name, description })) };
  return { ...shown, title };
}

const toDetailDocument = ({ kind, org, isUnion, locationLabel, actions = [], blocks = [] }: SheetDetail): PlaceDetailDoc => ({
  kind,
  org: org ?? null,
  isUnion: isUnion ?? false,
  locationLabel: locationLabel ?? null,
  actions: actions.map((action) => (action.type === "instagram" ? { ...action, postUrl: action.postUrl ?? null } : action)),
  blocks: blocks.map(toBlockDocument),
});

function toDocument(shown: SheetPlace, { festival, campus: at, now }: { festival: string; campus: Sheet["campus"]; now: Date }): MapPlaceDoc {
  const { id, category, title, subtitle = null, lat, lng, geometry, hours, order, orderByOption = {}, facets = {}, fields = [], actions = [] } = shown;
  return {
    _id: `${idPrefix(festival)}${id}`,
    layerSetId: festival,
    campus: at,
    category,
    location: geometry ?? { type: "Point", coordinates: [lng, lat] as Position },
    title,
    subtitle,
    hours: hours.map(({ startAt, endAt, label = null }) => ({ startAt: new Date(startAt), endAt: endAt === null ? null : new Date(endAt), label })),
    fields,
    actions,
    order,
    facets,
    orderByOption,
    detail: shown.detail === undefined ? null : toDetailDocument(shown.detail),
    updatedAt: now,
  };
}

const byId = (one: { id: string }, other: { id: string }): number => (one.id < other.id ? -1 : 1);

export const toSheet = (documents: readonly MapPlaceDoc[], festival: string): Sheet => ({
  campus: documents[0]?.campus as Sheet["campus"],
  places: documents.map((document) => toPlace(document, festival)).sort(byId),
});

export const toPlaceDocuments = ({ campus: at, places }: Sheet, festival: string, now: Date): MapPlaceDoc[] =>
  places.map((shown) => toDocument(shown, { festival, campus: at, now }));

/** Why a stored place would not come back from the file as it is: null when it would, to the last field. */
function lossOf(document: MapPlaceDoc, festival: string, at: Sheet["campus"]): string | null {
  const shown = toPlace(document, festival);
  const parsed = place.safeParse(shown);
  if (!parsed.success) return parsed.error.issues.map(({ path, message }) => `${path.join(".")} ${message}`).join(", ");
  const again: Record<string, unknown> = { ...toDocument(shown, { festival, campus: at, now: document.updatedAt }) };
  const stored: Record<string, unknown> = { ...document };
  const lost = [...new Set([...Object.keys(stored), ...Object.keys(again)])].filter((field) => !isDeepStrictEqual(stored[field], again[field]));
  return lost.length === 0 ? null : `${lost.join(", ")} would come back otherwise than stored`;
}

export function lostPlaces(documents: readonly MapPlaceDoc[], festival: string): Array<{ id: string; loss: string }> {
  const [first] = documents;
  return documents.flatMap((document) => {
    const loss = lossOf(document, festival, first?.campus as Sheet["campus"]);
    return loss === null ? [] : [{ id: String(document._id), loss }];
  });
}
