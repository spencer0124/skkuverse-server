import type { BilingualText } from "../building.types";
import type { FloorSpace } from "./building-catalog.types";

const DEPARTMENT_NAME = /[가-힣A-Za-z]+?(?:학과|학부)/g;

const MAX_FLOOR_DEPARTMENTS = 2;

interface DepartmentTally {
  spaceCount: number;
  lowestSpaceCd: string | null;
}

function compareSpaceCds(left: string | null, right: string | null): number {
  if (left === right) return 0;
  if (left === null) return 1;
  if (right === null) return -1;
  return left < right ? -1 : 1;
}

function lowerSpaceCd(left: string | null, right: string | null): string | null {
  return compareSpaceCds(left, right) <= 0 ? left : right;
}

function toDepartments(nameKo: string): string[] {
  return [...new Set(Array.from(nameKo.matchAll(DEPARTMENT_NAME), (match) => match[0]))];
}

export function toFloorDepartments(spaces: readonly FloorSpace[]): string[] {
  const tallyByName = new Map<string, DepartmentTally>();
  for (const { spaceCd, name } of spaces) {
    for (const department of toDepartments(name.ko)) {
      const tally = tallyByName.get(department);
      tallyByName.set(
        department,
        tally
          ? { spaceCount: tally.spaceCount + 1, lowestSpaceCd: lowerSpaceCd(tally.lowestSpaceCd, spaceCd) }
          : { spaceCount: 1, lowestSpaceCd: spaceCd },
      );
    }
  }
  return [...tallyByName]
    .sort(([, a], [, b]) => b.spaceCount - a.spaceCount || compareSpaceCds(a.lowestSpaceCd, b.lowestSpaceCd))
    .slice(0, MAX_FLOOR_DEPARTMENTS)
    .map(([department]) => department);
}

export function hasDistinctFacilityName(name: BilingualText, label: BilingualText): boolean {
  const nameKo = name.ko.trim().toLowerCase();
  return nameKo !== "" && !nameKo.includes(label.ko.trim().toLowerCase());
}
