import { Injectable } from "@nestjs/common";
import { Clock } from "../../infra/clock";
import { createDatasetLoader, type DatasetLoader } from "../../infra/dataset-loader";
import { SERVICE_IDS_BY_SUBJECT, SHUTTLE_FACTS_LOG_INTERVAL_MS } from "./bus-shuttle-facts.constants";
import { BusShuttleFactsReadError, BusShuttleFactsUnavailableError } from "./bus-shuttle-facts.error";
import { BusShuttleFactsRepository } from "./bus-shuttle-facts.repository";
import { toPeriodDay } from "./bus-shuttle-facts.rules";
import type { ServiceTimetables, ShuttleFactsSnapshot, SubjectFacts } from "./bus-shuttle-facts.types";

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
      revisionKey: [...subjects].map(([subject, facts]) => `${subject}@${facts.status === "published" ? facts.revision : facts.status}`).join("|"),
      timetablesOf: (serviceId) => this.timetablesOf(subjects, serviceId),
    };
  }

  private timetablesOf(subjects: ReadonlyMap<string, SubjectFacts>, serviceId: string): ServiceTimetables {
    const subject = this.subjectIdByServiceId.get(serviceId);
    const facts = subject === undefined ? undefined : subjects.get(subject);
    if (facts === undefined || facts.status !== "published") return facts ?? { status: "unpublished" };
    const periods = facts.facts.periods.flatMap(({ period, timetables }) =>
      timetables.filter(({ service }) => service === serviceId).map(({ patterns }) => ({ period, patterns })),
    );
    return { status: "published", dayOn: (on) => toPeriodDay(periods, on) };
  }

  private async loadSubjects(): Promise<ReadonlyMap<string, SubjectFacts>> {
    const subjects = Object.keys(SERVICE_IDS_BY_SUBJECT);
    return new Map(await Promise.all(subjects.map(async (subject) => [subject, await this.servedFactsOf(subject, null)] as const)));
  }

  // WHY: a revision the mirror refuses is passed over for the next older one, so the last good revision keeps serving
  // (umbrella ADR 0015, D3); with none good left, the subject is refused, never answered from the stored patterns.
  private async servedFactsOf(subject: string, below: number | null): Promise<SubjectFacts> {
    const stored = await this.repository.findNewestRevision(subject, below);
    if (stored === null) return below === null ? { status: "unpublished" } : { status: "refused" };
    if (stored.facts !== null) return { status: "published", revision: stored.revision, facts: stored.facts };
    return stored.revision === null ? { status: "refused" } : this.servedFactsOf(subject, stored.revision);
  }
}
