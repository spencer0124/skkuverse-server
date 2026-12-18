import type { AcademicPeriodKind, AcademicPeriodName } from "../../calendar/calendar.types";
import type { PeriodKey, PublishedRun } from "./bus-shuttle-facts.document";
import type { PeriodClass, PeriodDate, PeriodDay, ServicePeriod } from "./bus-shuttle-facts.types";

type AcademicServicePeriod = ServicePeriod & { period: { type: "academic" } & AcademicPeriodName };

// WHY: the order of an academic year's periods, and which are vacations, so a semester carries a semester's runs.
const ACADEMIC_PERIOD_ORDER: Readonly<Record<AcademicPeriodKind, { rank: number; isVacation: boolean }>> = {
  semester1: { rank: 0, isVacation: false },
  summer: { rank: 1, isVacation: true },
  semester2: { rank: 2, isVacation: false },
  winter: { rank: 3, isVacation: true },
};
const PERIODS_PER_YEAR = Object.keys(ACADEMIC_PERIOD_ORDER).length;

const rankOf = ({ year, kind }: AcademicPeriodName): number => year * PERIODS_PER_YEAR + ACADEMIC_PERIOD_ORDER[kind].rank;

const isVacation = (kind: AcademicPeriodKind): boolean => ACADEMIC_PERIOD_ORDER[kind].isVacation;
const periodClassOf = ({ kind }: AcademicPeriodName): PeriodClass => (isVacation(kind) ? "vacation" : "semester");

// SEE: docs/decisions/0015-campus-shuttles.md ("D9. A day resolves from the published periods")
export function toPeriodDay(periods: readonly ServicePeriod[], on: PeriodDate): PeriodDay {
  const periodClass = periodClassOf(on.academicPeriodName);
  const covering = periods.find(({ period }) => isCovering(period, on));
  if (covering) return { kind: "posted", runs: runsOn(covering, on.weekday), periodClass };
  const previous = toPreviousOfKind(periods, on.academicPeriodName);
  if (previous) return { kind: "previous", runs: runsOn(previous, on.weekday), periodClass };
  return periods.some(({ period }) => isAhead(period, on)) ? { kind: "none" } : { kind: "ended" };
}

function isCovering(period: PeriodKey, on: PeriodDate): boolean {
  if (period.type === "dated") return period.start <= on.date && on.date <= period.end;
  return rankOf(period) === rankOf(on.academicPeriodName);
}

function isAhead(period: PeriodKey, on: PeriodDate): boolean {
  return period.type === "dated" ? on.date < period.start : rankOf(on.academicPeriodName) < rankOf(period);
}

/** WHY: the most recent academic period before `name` of its own kind, semester or vacation (ADR 0015, D9). */
function toPreviousOfKind(periods: readonly ServicePeriod[], name: AcademicPeriodName): AcademicServicePeriod | undefined {
  return periods
    .filter((p): p is AcademicServicePeriod => p.period.type === "academic" && isVacation(p.period.kind) === isVacation(name.kind))
    .filter(({ period }) => rankOf(period) < rankOf(name))
    .reduce<AcademicServicePeriod | undefined>((latest, p) => (latest && rankOf(latest.period) >= rankOf(p.period) ? latest : p), undefined);
}

function runsOn({ patterns }: ServicePeriod, weekday: number): PublishedRun[] {
  return patterns.find(({ days }) => days.includes(weekday))?.runs ?? [];
}
