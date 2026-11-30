import type { PlaceDisplay } from "../../building/place/display/building-place-display.types";
import type { NoticeScheduleItemV2 } from "../notices.wire";
import { toOccurrences, toTimelineMinute } from "./notices-schedule.rules";
import type { ScheduleItem } from "./notices-schedule.schema";

type StoredEntry = ScheduleItem | NonNullable<ScheduleItem["parts"]>[number];
type StoredPlace = NonNullable<ScheduleItem["place"]>;
type ServedEntry = Omit<NoticeScheduleItemV2, "parts">;
type ServedPlace = NonNullable<ServedEntry["places"]>[number];
interface PlaceNames { placeIds: readonly string[]; displays: ReadonlyArray<PlaceDisplay | null> }

// CONTRACT(skkuverse-crawler): skkuverse-crawler/docs/notice-schedule/notice-schedule.schema.json deprecates `place`; an entry stored before `places` holds it alone.
const toStoredPlaces = ({ places, place }: Pick<StoredEntry, "places" | "place">): StoredPlace[] => places ?? (place ? [place] : []);

export const toPlaceIds = (items: readonly ScheduleItem[]): string[] => [...new Set(items.flatMap((item) => [item, ...(item.parts ?? [])]).flatMap((entry) => toStoredPlaces(entry).flatMap((place) => place.id ?? [])))];

function toServedPlace(place: StoredPlace, { placeIds, displays }: PlaceNames): ServedPlace {
  const display = place.id === undefined ? null : displays[placeIds.indexOf(place.id)];
  const name = display && (display.code ? `${display.name} ${display.code}` : display.name);
  return { text: place.text, name: name ?? null, mapTarget: display?.mapTarget ?? null };
}

// WHY: `evidence` stays in storage until the app shows it; the detail serves the rest with its occurrences.
function toServedEntry({ place, places, evidence: _evidence, parts: _parts, ...entry }: StoredEntry, names: PlaceNames): ServedEntry {
  const served = toStoredPlaces({ place, places }).map((stored) => toServedPlace(stored, names));
  return { ...entry, ...(served[0] && { place: served[0], places: served }), ...toOccurrences(entry) };
}

/** WHY: `displays` holds building's answer for each of `placeIds` at the same position, null where building names none. */
export function toScheduleItems(items: readonly ScheduleItem[], placeIds: readonly string[], displays: ReadonlyArray<PlaceDisplay | null>): NoticeScheduleItemV2[] {
  const names = { placeIds, displays };
  return items
    .map((item) => ({ item, minute: toTimelineMinute(item) }))
    .sort((a, b) => a.minute - b.minute)
    .map(({ item }) => ({ ...toServedEntry(item, names), ...(item.parts && { parts: item.parts.map((part) => toServedEntry(part, names)) }) }));
}
