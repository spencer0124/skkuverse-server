import { Injectable } from "@nestjs/common";
import { Clock } from "../../infra/clock";
import { createDatasetLoader, type DatasetLoader } from "../../infra/dataset-loader";
import { serviceConfigOf } from "../bus.rules";
import { SERVICE_IDS_BY_SUBJECT, SHUTTLE_FACTS_LOG_INTERVAL_MS } from "./bus-shuttle-facts.constants";
import { BusShuttleFactsReadError, BusShuttleFactsUnavailableError } from "./bus-shuttle-facts.error";
import { BusShuttleFactsRepository } from "./bus-shuttle-facts.repository";
import { isTermNotPosted, toContinuousDay, toFixedTermDay, toServedKey, toSubjectFacts } from "./bus-shuttle-facts.rules";
import type { ServiceRecords, ServiceTimetables, ShuttleFactsSnapshot, SubjectFacts } from "./bus-shuttle-facts.types";

// SEE: docs/decisions/0010-server-architecture.md (D1): the door to the published shuttle facts for other flows.
@Injectable()
export class BusShuttleFactsService {
  private readonly subjectIdByServiceId = new Map(Object.entries(SERVICE_IDS_BY_SUBJECT).flatMap(([subject, serviceIds]) => serviceIds.map((id) => [id, subject] as const)));
  private readonly subjects: DatasetLoader<ReadonlyMap<string, SubjectFacts>>;

  constructor(
    private readonly repository: BusShuttleFactsRepository,
    clock: Clock,
  ) {
    this.subjects = createDatasetLoader({
      name: "bus.shuttle_facts",
      load: () => this.loadSubjects(),
      clock,
      isReadError: (err): err is BusShuttleFactsReadError => err instanceof BusShuttleFactsReadError,
      toUnavailable: () => new BusShuttleFactsUnavailableError(),
      readFailedEvent: "bus.shuttle_facts.read_failed",
      logIntervalMs: SHUTTLE_FACTS_LOG_INTERVAL_MS,
    });
  }

  async current(): Promise<ShuttleFactsSnapshot> {
    const subjects = await this.subjects.get();
    return {
      revisionKey: [...subjects].map(([subject, facts]) => `${subject}@${toServedKey(facts)}`).join("|"),
      timetablesOf: (serviceId) => this.timetablesOf(subjects, serviceId),
    };
  }

  private timetablesOf(subjects: ReadonlyMap<string, SubjectFacts>, serviceId: string): ServiceTimetables {
    const subject = this.subjectIdByServiceId.get(serviceId);
    const facts = subject === undefined ? undefined : subjects.get(subject);
    if (facts === undefined || facts.status !== "published") return facts ?? { status: "unpublished" };
    const config = serviceConfigOf(serviceId);
    if (config === undefined) throw new Error(`${subject} publishes ${serviceId}, which the service config does not define`);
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

  private async loadSubjects(): Promise<ReadonlyMap<string, SubjectFacts>> {
    const subjects = Object.keys(SERVICE_IDS_BY_SUBJECT);
    return new Map(await Promise.all(subjects.map(async (subject) => [subject, toSubjectFacts(await this.repository.listTermVersions(subject))] as const)));
  }
}
