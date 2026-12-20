const CLASS_DAY_COUNT = /\s*\(수업일수[^)]*\)/g;

export function toSchoolRestDayLabel(title: string): string {
  return title.replace(CLASS_DAY_COUNT, "").trim();
}
