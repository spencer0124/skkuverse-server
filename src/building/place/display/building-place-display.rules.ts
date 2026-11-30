import { isBuildNo, isCampus, isSpaceCd, toDisplayNo } from "../../building.rules";
import type { BuildNo, Campus, SpaceCd } from "../../building.types";
import type { IndexedPlace, PinnedPlace, PlaceId, PlaceIndex, ResolvedPlace } from "../building-place.types";
import type { CampusBuilding, CampusPrimaryPlace, PlaceDisplay, PlaceMapTarget, PlaceSheet, StoredPlace } from "./building-place-display.types";

// WHY: a room says the most about where a session is, then a building, then a facility.
const SPECIFICITY: Readonly<Record<PinnedPlace["kind"], number>> = { space: 0, building: 1, facility: 2 };

const isPinned = (place: ResolvedPlace): place is PinnedPlace => place.kind !== "unresolved";

export function toStoredPlace(placeId: string): StoredPlace | null {
  const [kind, campus, ...keys] = placeId.split(":");
  const key = keys.join(":");
  if (!isCampus(campus) || key === "") return null;
  if (kind === "space") return isSpaceCd(key) ? { kind, campus, spaceCd: key } : null;
  if (kind === "building") return isBuildNo(key) ? { kind, campus, buildNo: key } : null;
  return kind === "facility" ? { kind, campus, slug: key } : null;
}

export function toPlaceId(place: PinnedPlace): PlaceId {
  if (place.kind === "space") return `space:${place.campus}:${place.spaceCd}`;
  if (place.kind === "building") return `building:${place.campus}:${place.buildNo}`;
  return `facility:${place.campus}:${place.slug}`;
}

function toBuildingDisplay(buildNo: string | undefined, campus: Campus, index: PlaceIndex): PlaceDisplay | null {
  const building = buildNo ? index.placeByKey.get(buildNo) : undefined;
  if (!building || building.campus !== campus) return null;
  const displayNo = toDisplayNo(building.buildNo, building.campus);
  const mapTarget = toMapTarget(building, null);
  return displayNo ? { name: building.name, code: displayNo, mapTarget } : { name: building.name, mapTarget };
}

const toMapTarget = ({ skkuId }: IndexedPlace, spaceCd: SpaceCd | null): PlaceMapTarget | null => (skkuId === null ? null : { skkuId, spaceCd });

const toSpaceBuildNo = ({ spaceCd, campus }: { spaceCd: SpaceCd; campus: Campus }, index: PlaceIndex): BuildNo | undefined => index.spacesByCd.get(spaceCd.toUpperCase())?.find((s) => s.campus === campus)?.buildNo;

export function toPlaceDisplay(place: StoredPlace, index: PlaceIndex): PlaceDisplay | null {
  if (place.kind === "building") return toBuildingDisplay(place.buildNo, place.campus, index);
  if (place.kind === "facility") {
    const facility = index.placeByKey.get(`${place.campus}:${place.slug}`);
    return facility ? { name: facility.name, mapTarget: toMapTarget(facility, null) } : null;
  }
  const building = toBuildingDisplay(toSpaceBuildNo(place, index), place.campus, index);
  return building ? { name: building.name, code: place.spaceCd, mapTarget: building.mapTarget && { ...building.mapTarget, spaceCd: place.spaceCd } } : null;
}

function toListedKey(place: StoredPlace, index: PlaceIndex): string | undefined {
  if (place.kind === "facility") return `${place.campus}:${place.slug}`;
  return place.kind === "building" ? place.buildNo : toSpaceBuildNo(place, index);
}

export function toPlaceSheet(place: StoredPlace, index: PlaceIndex): PlaceSheet | null {
  const key = toListedKey(place, index);
  const listed = key === undefined ? undefined : index.placeByKey.get(key);
  if (!listed || listed.campus !== place.campus || listed.skkuId === null) return null;
  return { skkuId: listed.skkuId, name: listed.name, code: toDisplayNo(listed.buildNo, listed.campus), campus: listed.campus };
}

export function buildingOf(place: ResolvedPlace): CampusBuilding | null {
  if (place.kind !== "space" && place.kind !== "building") return null;
  return { campus: place.campus, buildNo: place.buildNo };
}

export function pickPrimaryPlace(places: readonly ResolvedPlace[]): number | null {
  let primary: number | null = null;
  places.forEach((place, at) => {
    const current = primary === null ? undefined : places[primary];
    if (isPinned(place) && (!current || !isPinned(current) || SPECIFICITY[place.kind] < SPECIFICITY[current.kind])) primary = at;
  });
  return primary;
}

export function pickPrimaryPlacesByCampus(places: readonly ResolvedPlace[]): CampusPrimaryPlace[] {
  const campuses = [...new Set(places.filter(isPinned).map((p) => p.campus))];
  return campuses.map((campus: Campus) => {
    const onCampus = places.map((place) => (isPinned(place) && place.campus === campus ? place : null));
    const pinnedCount = onCampus.filter((p) => p !== null).length;
    const placeIndex = pickPrimaryPlace(onCampus.map((p) => p ?? { kind: "unresolved", reason: "unknown", campus: null })) ?? 0;
    return { campus, placeIndex, otherCount: pinnedCount - 1 };
  });
}
