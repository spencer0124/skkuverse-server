import { captureGroups } from "../shared/regex.util";
import { CAMPUSES, FACILITY_KINDS, BUILD_NO_PREFIX_BY_CAMPUS } from "./building.constants";
import type { FacilityDoc } from "./building.document";
import type { BilingualText, BuildNo, Campus, ConspaceCd, DisplayNo, FacilityKind, FacilityKindLabel, SkkuId, SpaceCd, WithBuildNo } from "./building.types";

const ROOFTOP_FLOOR_OFFSET = 1000;

export function floorSortKey(floorKo: string): number {
  const basement = captureGroups(floorKo, /^지하(\d+)층$/, 1);
  if (basement) return -parseInt(basement[0], 10);
  const rooftop = captureGroups(floorKo, /^옥탑(\d+)층$/, 1);
  if (rooftop) return ROOFTOP_FLOOR_OFFSET + parseInt(rooftop[0], 10);
  const floor = captureGroups(floorKo, /^(\d+)층$/, 1);
  if (floor) return parseInt(floor[0], 10);
  return Infinity;
}

export function hasBuildNo<T extends { buildNo: BuildNo | null }>(building: T): building is WithBuildNo<T> {
  return !!building.buildNo;
}

export function toDisplayNo(buildNo: BuildNo | null, campus: Campus): DisplayNo | null {
  if (!buildNo) return null;
  if (buildNo.startsWith(BUILD_NO_PREFIX_BY_CAMPUS[campus])) {
    return (buildNo.slice(1).replace(/^0+/, "") || "0") as DisplayNo;
  }
  return buildNo as string as DisplayNo;
}

export function isSkkuId(id: number): id is SkkuId {
  return Number.isSafeInteger(id) && id >= 1;
}

export function isBuildNo(buildNo: string): buildNo is BuildNo {
  return buildNo !== "";
}

export function isSpaceCd(spaceCd: string): spaceCd is SpaceCd {
  return spaceCd !== "";
}

export function isConspaceCd(conspaceCd: string): conspaceCd is ConspaceCd {
  return conspaceCd !== "";
}

export function isCampus(value: unknown): value is Campus {
  return (CAMPUSES as readonly unknown[]).includes(value);
}

type NamedFacilityKind = Exclude<FacilityKind, "other">;

const FACILITY_KIND_RULES: Readonly<Record<NamedFacilityKind, { label: BilingualText; categories: readonly string[] }>> = {
  printer: { label: { ko: "프린터", en: "Printer" }, categories: ["프린트매니저", "복사실"] },
  cafe: { label: { ko: "카페", en: "Cafe" }, categories: ["커피"] },
  convenienceStore: { label: { ko: "편의점", en: "Convenience store" }, categories: ["편의점"] },
  store: { label: { ko: "매점", en: "Store" }, categories: ["매점/문구"] },
  atm: { label: { ko: "ATM", en: "ATM" }, categories: ["ATM", "금융"] },
  vendingMachine: { label: { ko: "자판기", en: "Vending machine" }, categories: ["자판기"] },
  aed: { label: { ko: "AED", en: "AED" }, categories: ["제세동기(AED)"] },
};

const EXCLUDED_FACILITY_CATEGORIES: readonly string[] = ["PC실"];

export function toFacilityKind({ category }: Pick<FacilityDoc, "category">): FacilityKindLabel | null {
  if (EXCLUDED_FACILITY_CATEGORIES.includes(category.ko)) return null;
  const kind = FACILITY_KINDS.find(
    (candidate): candidate is NamedFacilityKind => candidate !== "other" && FACILITY_KIND_RULES[candidate].categories.includes(category.ko),
  );
  return kind ? { kind, label: FACILITY_KIND_RULES[kind].label } : { kind: "other", label: category };
}
