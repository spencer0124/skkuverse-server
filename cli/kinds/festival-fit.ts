import type { LayerSet } from "../../src/map/layer-set/map-layer-set.schema";
import type { MapPlaceDoc } from "../../src/map/map.document";
import { presentationFor } from "../../src/map/map.rules";
import { facetsOf, isValidActionValue, orderByOptionOf } from "../../src/map/event/map-event.rules";
import { sheetlessReason } from "../../src/map/event-details/map-event-details.rules";
import { isKnownMiniAppTarget } from "../../src/miniapps/miniapps.rules";
import { type Sheet, toPlaceDocuments } from "./festival-place";
import type { Problem } from "./kind";
import { toSeoulText } from "./seoul-time";

type Hours = MapPlaceDoc["hours"];
type Window = Hours[number];

const EPOCH = new Date(0);
const NEVER_MS = 8.64e15;
/** The app keys pins this finely: two places closer than this are one pin. */
const PIN_DECIMALS = 6;

const list = (names: readonly string[]): string => (names.length === 0 ? "none" : names.join(", "));

class Places {
  readonly #prefix: string;

  constructor(readonly documents: readonly MapPlaceDoc[], readonly festival: LayerSet) {
    this.#prefix = `${festival.layerSetId}-`;
  }

  idOf(document: MapPlaceDoc): string {
    return document._id.slice(this.#prefix.length);
  }

  /** By the place's id: the file may list the places in any order. */
  problem(document: MapPlaceDoc, field: ReadonlyArray<string | number>, message: string): Problem {
    return { path: [`places[${this.idOf(document)}]`, ...field], message };
  }

  priorityOf({ category }: MapPlaceDoc): number {
    return presentationFor(this.festival, category).pinPriority;
  }
}

const dayFacets = ({ facets }: LayerSet): LayerSet["facets"] => facets.filter(({ source }) => source === "hours");

function categoryProblems(places: Places): Problem[] {
  const known = Object.keys(places.festival.itemDefaults.byCategory);
  return places.documents
    .filter(({ category }) => !known.includes(category))
    .map((document) => places.problem(document, ["category"], `festival/${places.festival.layerSetId} has no category "${document.category}", only ${list(known)}; add it to itemDefaults.byCategory there, or it lands on the fallback layer`));
}

function dayProblems(places: Places): Problem[] {
  return dayFacets(places.festival).flatMap(({ options }) => {
    const isInADay = ({ startAt }: Window): boolean => options.some(({ window }) => window !== null && startAt >= window.from && startAt < window.until);
    return places.documents.flatMap((document) =>
      document.hours.flatMap((window, i) => (isInADay(window) ? [] : [places.problem(document, ["hours", i, "startAt"], `${toSeoulText(window.startAt)} is in no day of festival/${places.festival.layerSetId} (${list(options.map(({ id }) => id))}), so no day tab would show it`)])),
    );
  });
}

function unreadFilterProblems(places: Places): Problem[] {
  return places.documents.flatMap((document) => {
    const dropped: string[] = [];
    facetsOf(document, places.festival, dropped);
    orderByOptionOf(document, places.festival, dropped);
    return dropped.map((reason) => places.problem(document, [], `the server would leave this out: ${reason.replace(`${document._id}: `, "")}`));
  });
}

/** In a list with a filter, a place without a tag shows under no option; in one sorted by day, a place without that day's order has no place. */
function listProblems(places: Places): Problem[] {
  const { festival } = places;
  const documents = places.documents.filter(({ category }) => Object.hasOwn(festival.itemDefaults.byCategory, category));
  return festival.chips.flatMap(({ layerIds, list: shown }) => {
    if (!shown) return [];
    const tagFacets = festival.facets.filter(({ id, source }) => source === "tag" && shown.facetIds.includes(id));
    return documents
      .filter(({ category }) => layerIds.includes(presentationFor(festival, category).layerId))
      .flatMap((document) => {
        const optionIds = facetsOf(document, festival, []);
        const untagged = tagFacets.filter(({ id }) => optionIds[id]?.length !== 1).map(({ id, options }) => places.problem(document, ["facets", id], `needs exactly one of ${list(options.map((option) => option.id))}: its list filters by it`));
        const { scopeFacetId } = shown.sort;
        const unordered = (scopeFacetId === null ? [] : (optionIds[scopeFacetId] ?? [])).filter((day) => document.orderByOption?.[day] === undefined);
        return [...untagged, ...unordered.map((day) => places.problem(document, ["orderByOption", day], "is missing: its list has an order of its own for each day"))];
      });
  });
}

function tapProblems(places: Places, miniApps: ReadonlyMap<string, unknown>): Problem[] {
  const isKnown = (target: string): boolean => isKnownMiniAppTarget(target, miniApps);
  return places.documents.flatMap((document) => {
    const { actions, detail = null } = document;
    const broken = actions.flatMap((action, i) => (isValidActionValue(action, isKnown) ? [] : [places.problem(document, ["actions", i, "actionValue"], brokenActionMessage(action))]));
    const isSheetless = detail !== null && sheetlessReason(document, places.festival) !== null;
    return isSheetless ? [...broken, places.problem(document, ["detail"], `the category "${document.category}" opens no sheet, so nobody would see it`)] : broken;
  });
}

const brokenActionMessage = ({ actionType, actionValue }: MapPlaceDoc["actions"][number]): string =>
  actionType === "miniapp"
    ? `"${actionValue}" names no registered mini app, so the app would leave the button out; \`list mini-app\` prints their ids`
    : `"${actionValue}" is nothing ${actionType} can open, so the app would leave the button out`;

const endOf = ({ endAt }: Window): number => endAt?.getTime() ?? NEVER_MS;
const isOpenTogether = (one: Hours, other: Hours): boolean =>
  one.length === 0 || other.length === 0 || one.some((a) => other.some((b) => a.startAt.getTime() < endOf(b) && b.startAt.getTime() < endOf(a)));
const coversAll = (head: Hours, member: Hours): boolean =>
  head.length === 0 || (member.length > 0 && member.every((inner) => head.some((outer) => outer.startAt <= inner.startAt && endOf(inner) <= endOf(outer))));

/** One point shows one pin. Places may share it when they are never open together, or under a head that always wins it. */
function pinProblems(places: Places): Problem[] {
  const byPoint = new Map<string, MapPlaceDoc[]>();
  for (const document of places.documents) {
    if (document.location.type !== "Point") continue;
    const point = document.location.coordinates.map((degree) => degree.toFixed(PIN_DECIMALS)).join(",");
    byPoint.set(point, [...(byPoint.get(point) ?? []), document]);
  }
  const isHeadOf = (group: MapPlaceDoc[]) => (head: MapPlaceDoc): boolean =>
    group.every((member) => member === head || (places.priorityOf(head) > places.priorityOf(member) && coversAll(head.hours, member.hours)));
  return [...byPoint.values()]
    .filter((group) => !group.some(isHeadOf(group)))
    .flatMap((group) =>
      group.flatMap((document, i) => {
        const hiding = group.slice(0, i).find((other) => isOpenTogether(other.hours, document.hours));
        if (hiding === undefined) return [];
        return [places.problem(document, ["lat"], `stands on the point of ${places.idOf(hiding)} while both are open, so one pin hides the other; correct the point, or put both under a place whose category has a higher pinPriority and whose hours cover theirs`)];
      }),
    );
}

const isFirst = (problem: Problem, i: number, all: Problem[]): boolean =>
  all.findIndex(({ path, message }) => message === problem.message && path.join() === problem.path.join()) === i;

/** What of a sheet the app would hide, drop or put in the wrong place, given the festival's layers. */
export function fitProblems(sheet: Sheet, festival: LayerSet, miniApps: ReadonlyMap<string, unknown>): Problem[] {
  const places = new Places(toPlaceDocuments(sheet, festival.layerSetId, EPOCH), festival);
  return [...categoryProblems(places), ...dayProblems(places), ...unreadFilterProblems(places), ...listProblems(places), ...tapProblems(places, miniApps), ...pinProblems(places)].filter(isFirst);
}
