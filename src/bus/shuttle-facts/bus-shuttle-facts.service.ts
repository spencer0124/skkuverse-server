import { Injectable } from "@nestjs/common";
import { Clock } from "../../infra/clock";
import { createDatasetLoader, type DatasetLoader } from "../../infra/dataset-loader";
import { SERVICE_IDS_BY_SUBJECT, SHUTTLE_FACTS_LOG_INTERVAL_MS } from "./bus-shuttle-facts.constants";
import { BusShuttleFactsReadError, BusShuttleFactsUnavailableError } from "./bus-shuttle-facts.error";
import { toServiceTimetables } from "./bus-shuttle-facts.mapper";
import { BusShuttleFactsRepository } from "./bus-shuttle-facts.repository";
import { toServedKey, toSubjectFacts } from "./bus-shuttle-facts.rules";
import type { ShuttleFactsSnapshot, SubjectFacts } from "./bus-shuttle-facts.types";

@Injectable()
export class BusShuttleFactsService {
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
      timetablesOf: (serviceId) => toServiceTimetables(serviceId, subjects),
    };
  }

  private async loadSubjects(): Promise<ReadonlyMap<string, SubjectFacts>> {
    const subjects = Object.keys(SERVICE_IDS_BY_SUBJECT);
    return new Map(await Promise.all(subjects.map(async (subject) => [subject, toSubjectFacts(await this.repository.listTermVersions(subject))] as const)));
  }
}
