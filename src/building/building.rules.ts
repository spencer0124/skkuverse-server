import { CAMPUSES, FACILITY_KINDS, SKKU_CAMPUS_CODE } from "./building.constants";
import type { FacilityDoc } from "./building.document";
import type { BilingualText, BuildNo, Campus, DisplayNo, FacilityKind, FacilityKindLabel, SkkuId, SpaceCd, WithBuildNo } from "./building.types";

export function hasBuildNo<T extends { buildNo: BuildNo | null }>(building: T): building is WithBuildNo<T> {
  return !!building.buildNo;
}

/** QUIRK(skku): a few buildings (the E Center) have a buildNo without the campus digit, shown as is. */
export function toDisplayNo(buildNo: BuildNo | null, campus: Campus): DisplayNo | null {
  if (!buildNo) return null;
  if (buildNo.startsWith(SKKU_CAMPUS_CODE[campus])) {
    return (buildNo.slice(1).replace(/^0+/, "") || "0") as DisplayNo;
  }
  return buildNo as string as DisplayNo;
}

/** QUIRK(skku): campusMap.do assigns building ids and publishes no spec; every id seen is a positive integer. */
export function isSkkuId(id: number): id is SkkuId {
  return Number.isSafeInteger(id) && id >= 1;
}

export function isBuildNo(buildNo: string): buildNo is BuildNo {
  return buildNo !== "";
}

export function isSpaceCd(spaceCd: string): spaceCd is SpaceCd {
  return spaceCd !== "";
}

export function isCampus(value: unknown): value is Campus {
  return (CAMPUSES as readonly unknown[]).includes(value);
}

type NamedFacilityKind = Exclude<FacilityKind, "other">;

// QUIRK(skku): `categories` are sisulList's Korean category names, not codes.
const FACILITY_KIND_RULES: Readonly<Record<NamedFacilityKind, { label: BilingualText; categories: readonly string[] }>> = {
  printer: { label: { ko: "프린터", en: "Printer" }, categories: ["프린트매니저", "복사실"] },
  cafe: { label: { ko: "카페", en: "Cafe" }, categories: ["커피"] },
  convenienceStore: { label: { ko: "편의점", en: "Convenience store" }, categories: ["편의점"] },
  store: { label: { ko: "매점", en: "Store" }, categories: ["매점/문구"] },
  atm: { label: { ko: "ATM", en: "ATM" }, categories: ["ATM", "금융"] },
  vendingMachine: { label: { ko: "자판기", en: "Vending machine" }, categories: ["자판기"] },
  aed: { label: { ko: "AED", en: "AED" }, categories: ["제세동기(AED)"] },
};

// EVIDENCE: 12 of the 39 rows in this category are libraries, labs, education rooms, cafes or a multimedia room (2026-12-18, ADR 0025 D2).
const EXCLUDED_FACILITY_CATEGORIES: readonly string[] = ["PC실"];

export function toFacilityKind({ category }: Pick<FacilityDoc, "category">): FacilityKindLabel | null {
  if (EXCLUDED_FACILITY_CATEGORIES.includes(category.ko)) return null;
  const kind = FACILITY_KINDS.find(
    (candidate): candidate is NamedFacilityKind => candidate !== "other" && FACILITY_KIND_RULES[candidate].categories.includes(category.ko),
  );
  return kind ? { kind, label: FACILITY_KIND_RULES[kind].label } : { kind: "other", label: category };
}
