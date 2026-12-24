import { serviceConfigOf } from "../bus.rules";
import { SERVICE_IDS_BY_SUBJECT } from "./bus-shuttle-facts.constants";
import { isTermNotPosted, toContinuousDay, toFixedTermDay } from "./bus-shuttle-facts.rules";
import type { ServiceRecords, ServiceTimetables, SubjectFacts } from "./bus-shuttle-facts.types";

const SUBJECT_ID_BY_SERVICE_ID = new Map(Object.entries(SERVICE_IDS_BY_SUBJECT).flatMap(([subjectId, serviceIds]) => serviceIds.map((id) => [id, subjectId] as const)));

export function toSubjectId(serviceId: string): string | null {
  return SUBJECT_ID_BY_SERVICE_ID.get(serviceId) ?? null;
}

export function toServiceTimetables(serviceId: string, factsBySubjectId: ReadonlyMap<string, SubjectFacts>): ServiceTimetables {
  const subjectId = toSubjectId(serviceId);
  const facts = subjectId === null ? undefined : factsBySubjectId.get(subjectId);
  if (facts === undefined || facts.status !== "published") return facts ?? { status: "unpublished" };
  const config = serviceConfigOf(serviceId);
  if (config === undefined) throw new Error(`${subjectId} publishes ${serviceId}, which the service config does not define`);
  const records: ServiceRecords = {
    terms: facts.terms.flatMap(({ term, facts: served }) =>
      served.services.filter(({ id }) => id === serviceId).map(({ timetable }) => ({ term, dates: served.dates, patterns: timetable })),
    ),
    refusedTerms: facts.refusedTerms,
  };
  if (config.operation === "fixed-term") return { status: "published", operation: "fixed-term", dayOn: (on) => toFixedTermDay(records, on) };
  return {
    status: "published",
    operation: "continuous",
    dayOn: (on) => toContinuousDay(records, config.usualWeekdays, on),
    isNotPosted: (term) => isTermNotPosted(records, term),
  };
}
