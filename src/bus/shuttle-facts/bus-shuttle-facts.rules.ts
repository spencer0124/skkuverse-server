import type { AcademicPeriodName } from "../../calendar/calendar.types";
import type { IdentifiedTermVersion, PublishedRun, StoredTermVersion } from "./bus-shuttle-facts.document";
import type {
  ContinuousDay,
  FixedTermDay,
  PeriodDate,
  ServedTerm,
  ServiceRecords,
  ServiceTerm,
  SubjectFacts,
} from "./bus-shuttle-facts.types";

export const toTermKey = ({ year, kind }: AcademicPeriodName): string => `${year}-${kind}`;

const isSameTerm = (first: AcademicPeriodName, second: AcademicPeriodName): boolean => first.year === second.year && first.kind === second.kind;

const isRefused = ({ refusedTerms }: ServiceRecords, term: AcademicPeriodName): boolean => refusedTerms.some((refused) => isSameTerm(refused, term));

function runsOn({ patterns }: ServiceTerm, weekday: number): PublishedRun[] {
  return patterns.find(({ days }) => days.includes(weekday))?.runs ?? [];
}

// WHY: a posted term lists no run on the weekdays its patterns leave out, so those days are left out, never guessed.
function toPostedDay(record: ServiceTerm, weekday: number): { kind: "posted"; runs: PublishedRun[] } | { kind: "hidden" } {
  const runs = runsOn(record, weekday);
  return runs.length === 0 ? { kind: "hidden" } : { kind: "posted", runs };
}

// SEE: docs/decisions/0015-campus-shuttles.md ("D9. A day resolves from the term records")
export function toContinuousDay(records: ServiceRecords, usualWeekdays: readonly number[], on: PeriodDate): ContinuousDay {
  const term = on.academicPeriodName;
  if (isRefused(records, term)) return { kind: "refused" };
  const record = records.terms.find((served) => isSameTerm(served.term, term));
  if (record) return toPostedDay(record, on.weekday);
  return usualWeekdays.includes(on.weekday) ? { kind: "notPosted", term } : { kind: "hidden" };
}

export function isTermNotPosted(records: ServiceRecords, term: AcademicPeriodName): boolean {
  return !isRefused(records, term) && !records.terms.some((served) => isSameTerm(served.term, term));
}

// SEE: docs/decisions/0015-campus-shuttles.md ("D9. A day resolves from the term records")
export function toFixedTermDay(records: ServiceRecords, on: PeriodDate): FixedTermDay {
  const term = on.academicPeriodName;
  if (isRefused(records, term)) return { kind: "refused" };
  const covering = records.terms.find((served) => isSameTerm(served.term, term) && isWithinDates(served, on.date));
  if (covering) return toPostedDay(covering, on.weekday);
  const next = nextToStart(records.terms, on.date);
  if (!next) return { kind: "ended" };
  const runs = runsOn(next, on.weekday);
  return runs.length === 0 ? { kind: "hidden" } : { kind: "upcoming", start: next.dates.start, runs };
}

function isWithinDates({ dates }: ServiceTerm, date: string): boolean {
  return dates !== null && dates.start <= date && date <= dates.end;
}

type DatedServiceTerm = ServiceTerm & { dates: NonNullable<ServiceTerm["dates"]> };

// WHY: dates are YYYY-MM-DD, so string order is date order.
function nextToStart(terms: readonly ServiceTerm[], date: string): DatedServiceTerm | undefined {
  return terms
    .filter((served): served is DatedServiceTerm => served.dates !== null && date < served.dates.start)
    .reduce<DatedServiceTerm | undefined>((nearest, served) => (nearest && nearest.dates.start <= served.dates.start ? nearest : served), undefined);
}

const isIdentified = (stored: StoredTermVersion): stored is IdentifiedTermVersion => stored.term !== null;

// WHY: each term serves its newest readable version, so a refused newer one passes over to the last good one (umbrella
// ADR 0015, D3). A term with none is refused for its own dates; versions that cannot say their term refuse the subject.
// `versions` come newest first.
export function toSubjectFacts(versions: readonly StoredTermVersion[]): SubjectFacts {
  if (versions.length === 0) return { status: "unpublished" };
  const identified = versions.filter(isIdentified);
  if (identified.length < versions.length) return { status: "refused" };
  const byTerm = new Map<string, { term: AcademicPeriodName; served: ServedTerm | null }>();
  for (const { term, version, facts } of identified) {
    const entry = byTerm.get(toTermKey(term)) ?? { term, served: null };
    if (entry.served === null && facts !== null) entry.served = { term, version, facts };
    byTerm.set(toTermKey(term), entry);
  }
  const terms = [...byTerm.values()].flatMap(({ served }) => (served ? [served] : []));
  const refusedTerms = [...byTerm.values()].flatMap(({ term, served }) => (served ? [] : [term]));
  return { status: "published", terms, refusedTerms };
}

/** WHY: names each served version, so a week cached from older versions is dropped when one changes. */
export function toServedKey(facts: SubjectFacts): string {
  if (facts.status !== "published") return facts.status;
  return [...facts.terms.map(({ term, version }) => `${toTermKey(term)}:${version}`), ...facts.refusedTerms.map((term) => `${toTermKey(term)}:refused`)].join(",");
}
