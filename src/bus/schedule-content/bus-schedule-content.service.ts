import { Injectable } from "@nestjs/common";
import { CalendarService } from "../../calendar/calendar.service";
import { AppError } from "../../http/app.error";
import { Clock } from "../../infra/clock";
import { createDatasetLoader, type DatasetLoader } from "../../infra/dataset-loader";
import logger from "../../infra/logger";
import { serviceConfigOf } from "../bus.rules";
import { BusShuttleFactsService } from "../shuttle-facts/bus-shuttle-facts.service";
import type { ShuttleFactsSnapshot } from "../shuttle-facts/bus-shuttle-facts.types";
import { BUS_SCHEDULE_CONTENT_LOG_INTERVAL_MS } from "./bus-schedule-content.constants";
import { BusScheduleContentReadError, BusScheduleContentUnavailableError } from "./bus-schedule-content.error";
import { BusScheduleContentRepository } from "./bus-schedule-content.repository";
import type { ScheduleContent, ServedTimetables, ServiceNoticesRevision } from "./bus-schedule-content.types";

@Injectable()
export class BusScheduleContentService {
  private loggedNoticesRevision: number | null = null;
  private readonly serviceNotices: DatasetLoader<ServiceNoticesRevision>;

  constructor(
    private readonly repository: BusScheduleContentRepository,
    private readonly calendar: CalendarService,
    private readonly shuttleFacts: BusShuttleFactsService,
    clock: Clock,
  ) {
    this.serviceNotices = createDatasetLoader({
      name: "bus.service_notices",
      load: () => this.loadServiceNotices(),
      clock,
      isReadError: (err): err is BusScheduleContentReadError => err instanceof BusScheduleContentReadError,
      toUnavailable: () => new BusScheduleContentUnavailableError(),
      readFailedEvent: "bus.service_notices.read_failed",
      logIntervalMs: BUS_SCHEDULE_CONTENT_LOG_INTERVAL_MS,
    });
  }

  async current(): Promise<ScheduleContent> {
    const [{ revision, services }, calendar, facts] = await Promise.all([
      this.serviceNotices.get(),
      this.asScheduleUnavailable(this.calendar.current()),
      this.asScheduleUnavailable(this.shuttleFacts.current()),
    ]);
    const contentOf = (serviceId: string) => (Object.hasOwn(services, serviceId) ? services[serviceId] : undefined);
    return {
      revisionKey: `${revision}.${calendar.revisionKey}.${facts.revisionKey}`,
      dayOf: (dateStr) => calendar.dayOf(dateStr),
      timetablesOf: (serviceId) => this.servedTimetablesOf(facts, serviceId),
      noticesOf: (serviceId) => contentOf(serviceId)?.notices ?? [],
      suspendOf: (serviceId) => contentOf(serviceId)?.suspend ?? null,
    };
  }

  private servedTimetablesOf(facts: ShuttleFactsSnapshot, serviceId: string): ServedTimetables {
    const timetables = facts.timetablesOf(serviceId);
    if (timetables.status === "refused") throw new BusScheduleContentUnavailableError();
    if (timetables.status === "unpublished") return timetables;
    if (timetables.operation === "fixed-term") return { ...timetables, dayOn: (on) => this.servedDay(timetables.dayOn(on)) };
    return { ...timetables, dayOn: (on) => this.servedDay(timetables.dayOn(on)) };
  }

  private servedDay<Day extends { kind: string }>(day: Day): Exclude<Day, { kind: "refused" }> {
    if (day.kind === "refused") throw new BusScheduleContentUnavailableError();
    return day as Exclude<Day, { kind: "refused" }>;
  }

  private async asScheduleUnavailable<T>(read: Promise<T>): Promise<T> {
    try {
      return await read;
    } catch (err) {
      if (err instanceof AppError && err.httpStatus === 503) throw new BusScheduleContentUnavailableError();
      throw err;
    }
  }

  private async loadServiceNotices(): Promise<ServiceNoticesRevision | null> {
    const stored = await this.repository.findServiceNotices();
    if (stored === null) return null;
    const unknownIds = Object.keys(stored.services).filter((serviceId) => serviceConfigOf(serviceId) === undefined);
    this.logUnknownServices(stored.revision, unknownIds);
    const services = Object.fromEntries(Object.entries(stored.services).filter(([serviceId]) => !unknownIds.includes(serviceId)));
    return { revision: stored.revision, services };
  }

  private logUnknownServices(revision: number, serviceIds: readonly string[]): void {
    if (revision === this.loggedNoticesRevision) return;
    this.loggedNoticesRevision = revision;
    for (const serviceId of serviceIds) {
      logger.warn({ event: "bus.service_notices.item_left_out", revision, serviceId }, "Service notices left out: the code defines no such service");
    }
  }
}
