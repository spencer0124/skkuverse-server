import { Injectable } from "@nestjs/common";
import { Clock } from "../infra/clock";
import config from "../infra/config";
import { createDatasetLoader, type DatasetLoader } from "../infra/dataset-loader";
import type { LogThrottle } from "../shared/log-throttle.types";
import { createLogThrottle } from "../shared/log-throttle.util";
import logger from "../infra/logger";
import { ACADEMIC_READ_RETRY_MS, REST_DAYS_LOG_INTERVAL_MS, RULE_FALLBACK_LOG_INTERVAL_MS } from "./calendar.constants";
import { CalendarReadError, CalendarUnavailableError } from "./calendar.error";
import { lookupPublicHoliday, toCalendarDay } from "./calendar.mapper";
import { CalendarRepository } from "./calendar.repository";
import type { AcademicCalendarDoc } from "./calendar.document";
import type { CalendarDay, CalendarSnapshot, RestDays, RestDaysRevision } from "./calendar.types";

@Injectable()
export class CalendarService {
  private readonly rulesFallbackThrottle: LogThrottle;
  private readonly academicFallbackThrottle: LogThrottle;
  private readonly academicReadFailedThrottle: LogThrottle;
  private readonly restDays: DatasetLoader<RestDaysRevision>;
  private academicReadHeldUntilMs = 0;

  constructor(
    private readonly repository: CalendarRepository,
    private readonly clock: Clock,
  ) {
    this.rulesFallbackThrottle = createLogThrottle(RULE_FALLBACK_LOG_INTERVAL_MS, () => this.clock.now().getTime());
    this.academicFallbackThrottle = createLogThrottle(RULE_FALLBACK_LOG_INTERVAL_MS, () => this.clock.now().getTime());
    this.academicReadFailedThrottle = createLogThrottle(ACADEMIC_READ_RETRY_MS, () => this.clock.now().getTime());
    this.restDays = createDatasetLoader({
      name: "calendar.rest_days",
      load: () => repository.findRestDays(),
      clock,
      isReadError: (err): err is CalendarReadError => err instanceof CalendarReadError,
      toUnavailable: () => new CalendarUnavailableError(),
      readFailedEvent: "calendar.rest_days.read_failed",
      logIntervalMs: REST_DAYS_LOG_INTERVAL_MS,
    });
  }

  async publicHolidayName(dateStr: string): Promise<string | null> {
    const { name, ruledYear } = lookupPublicHoliday(dateStr, await this.repository.listPublicHolidayYears());
    if (ruledYear !== null) this.warnRuledPublicHolidays(ruledYear);
    return name;
  }

  async current(): Promise<CalendarSnapshot> {
    const [{ revision, restDays }, academicYears] = await Promise.all([this.restDays.get(), this.listAcademicYears()]);
    const crawledVersions = [...academicYears].sort((a, b) => a.year - b.year).map((doc) => `${doc.year}@${doc.contentHash}`);
    return {
      revisionKey: [String(revision), ...crawledVersions].join("|"),
      dayOf: (dateStr) => this.dayOf(dateStr, restDays, academicYears),
    };
  }

  private async listAcademicYears(): Promise<readonly AcademicCalendarDoc[]> {
    if (this.clock.now().getTime() < this.academicReadHeldUntilMs) return [];
    try {
      return await this.repository.listAcademicYears();
    } catch (err) {
      if (config.cache.enabled) this.academicReadHeldUntilMs = this.clock.now().getTime() + ACADEMIC_READ_RETRY_MS;
      const ticket = this.academicReadFailedThrottle.take("read_failed");
      if (ticket) {
        logger.error(
          { event: "academic_calendar.read_failed", err, suppressed: ticket.suppressed },
          "Academic calendars unreadable with none cached, answering every year from the rule",
        );
      }
      return [];
    }
  }

  private async dayOf(dateStr: string, restDays: RestDays, academicYears: readonly AcademicCalendarDoc[]): Promise<CalendarDay> {
    const { day, ruledYears } = toCalendarDay(dateStr, { restDays, academicYears, publicHolidayYears: await this.repository.listPublicHolidayYears() });
    for (const { ruled, year } of ruledYears) {
      if (ruled === "semesters") this.warnRuledSemesters(year);
      else this.warnRuledPublicHolidays(year);
    }
    return day;
  }

  private warnRuledSemesters(academicYear: number): void {
    const ticket = this.academicFallbackThrottle.take(String(academicYear));
    if (!ticket) return;
    logger.warn(
      { event: "academic_calendar.rule_fallback", academicYear, suppressed: ticket.suppressed },
      "No crawled academic calendar for the year, answering its semesters from the rule",
    );
  }

  private warnRuledPublicHolidays(year: number): void {
    const ticket = this.rulesFallbackThrottle.take(String(year));
    if (!ticket) return;
    logger.warn(
      { event: "holidays.lookup.rules_fallback", year, suppressed: ticket.suppressed },
      "No stored calendar for the year, answering holidays from rules",
    );
  }
}
