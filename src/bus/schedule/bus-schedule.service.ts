import { Injectable } from "@nestjs/common";
import crypto from "crypto";
import moment from "moment-timezone";
import { AppError } from "../../http/app.error";
import { withEtag } from "../../http/etag.interceptor";
import type { WithEtag } from "../../http/response.types";
import { createCachedLoader, type CachedLoader } from "../../infra/cached-loader";
import { Clock } from "../../infra/clock";
import logger from "../../infra/logger";
import { createLogThrottle } from "../../shared/log-throttle.util";
import { KST_TIME_ZONE } from "../../shared/time-zone.constants";
import { serviceConfigOf } from "../bus.rules";
import { BusScheduleContentService } from "../schedule-content/bus-schedule-content.service";
import type { SuspendDates } from "../schedule-content/bus-schedule-content.types";
import { WEEK_CACHE_TTL_MS } from "./bus-schedule.constants";
import { toServiceDay } from "./bus-schedule.mapper";
import { BusScheduleRepository } from "./bus-schedule.repository";
import { firstSelectableDate, isWeekStartInRange, needsCalendarDay, toResumeDate, toSuspendedDay } from "./bus-schedule.rules";
import type { BusScheduleDoc } from "./bus-schedule.document";
import type { DayTimetables, WeekRequest } from "./bus-schedule.types";
import type { ScheduleDay, ScheduleWeek, SmartSchedule } from "./bus-schedule.wire";

const DATE_FORMAT = "YYYY-MM-DD";
const HOUR_MS = 60 * 60_000;
const WEEK_STALE_WINDOW_MS = HOUR_MS;

@Injectable()
export class BusScheduleService {
  private readonly weeks = new Map<string, CachedLoader<ScheduleWeek>>();
  private weeksRevisionKey: string | null = null;
  private readonly weekCallThrottle = createLogThrottle(HOUR_MS);
  private readonly noDataThrottle = createLogThrottle(HOUR_MS);
  private readonly patternConflictThrottle = createLogThrottle(HOUR_MS);

  constructor(
    private readonly repository: BusScheduleRepository,
    private readonly content: BusScheduleContentService,
    private readonly clock: Clock,
  ) {}

  async getWeek(serviceId: string, from: string | undefined): Promise<WithEtag<ScheduleWeek>> {
    const ticket = this.weekCallThrottle.take(serviceId);
    if (ticket) {
      logger.warn({ event: "bus.schedule.week_endpoint_called", serviceId, suppressed: ticket.suppressed }, "deprecated: /week endpoint called, use /smart");
    }
    if (from !== undefined && !isWeekStartInRange(from, this.clock.now())) {
      throw new AppError("INVALID_DATE_FORMAT", "from must be a date within a year of today", 400);
    }
    const week = await this.resolveWeek(serviceId, from);
    if (!week) throw new AppError("SERVICE_NOT_FOUND", `Unknown serviceId: ${serviceId}`, 404);
    const hash = crypto.createHash("md5").update(JSON.stringify(week)).digest("hex");
    return withEtag(week, `"week-${serviceId}-${week.from}-${hash}"`);
  }

  async resolveWeek(serviceId: string, fromDate?: string): Promise<ScheduleWeek | null> {
    const serviceConfig = serviceConfigOf(serviceId);
    if (!serviceConfig) return null;
    const ref = fromDate ? moment.tz(fromDate, DATE_FORMAT, KST_TIME_ZONE) : moment(this.clock.now()).tz(KST_TIME_ZONE);
    const from = ref.clone().isoWeekday(1).startOf("day").format(DATE_FORMAT);
    const content = await this.content.current();
    const week = await this.weekLoader({ serviceId, from, serviceConfig, content }).get();
    return { ...week, requestedFrom: fromDate || null };
  }

  async resolveSmartSchedule(serviceId: string): Promise<SmartSchedule | null> {
    const serviceConfig = serviceConfigOf(serviceId);
    if (!serviceConfig) return null;
    const content = await this.content.current();
    const today = moment(this.clock.now()).tz(KST_TIME_ZONE);
    const suspend = content.suspendOf(serviceId);
    const suspended = this.suspendedResult(serviceId, suspend, today);
    if (suspended) return suspended;

    const thisMonday = today.clone().isoWeekday(1).startOf("day");
    const thisWeek = await this.weekLoader({ serviceId, from: thisMonday.format(DATE_FORMAT), serviceConfig, content }).get();
    let selectedDate = firstSelectableDate(thisWeek.days, today.isoWeekday() - 1);
    let shown = thisWeek;
    if (!selectedDate) {
      shown = await this.weekLoader({ serviceId, from: thisMonday.clone().add(1, "week").format(DATE_FORMAT), serviceConfig, content }).get();
      selectedDate = firstSelectableDate(shown.days, 0);
    }
    if (!selectedDate) return this.noDataResult(serviceId);
    const suspendedFromOpening = this.suspendedResult(serviceId, suspend, moment.tz(selectedDate, DATE_FORMAT, KST_TIME_ZONE));
    if (suspendedFromOpening) return suspendedFromOpening;
    return { serviceId, status: "active", from: shown.from, selectedDate, days: this.toShownDays(shown.days, suspend) };
  }

  async resolveFollowingWeek(serviceId: string, from: string): Promise<ScheduleDay[] | null> {
    const serviceConfig = serviceConfigOf(serviceId);
    if (!serviceConfig) return null;
    const content = await this.content.current();
    const nextMonday = moment.tz(from, DATE_FORMAT, KST_TIME_ZONE).add(1, "week").format(DATE_FORMAT);
    const week = await this.weekLoader({ serviceId, from: nextMonday, serviceConfig, content }).get();
    return this.toShownDays(week.days, content.suspendOf(serviceId));
  }

  async hasEnded(serviceId: string): Promise<boolean> {
    const today = await this.publishedToday(serviceId);
    return today !== null && today.timetables.operation === "fixed-term" && today.timetables.dayOn(today.period).kind === "ended";
  }

  async isTimetableNotPosted(serviceId: string): Promise<boolean> {
    const today = await this.publishedToday(serviceId);
    return today !== null && today.timetables.operation === "continuous" && today.timetables.isNotPosted(today.period.academicPeriodName);
  }

  async isSuspendedOn(serviceId: string, date: string): Promise<boolean> {
    const content = await this.content.current();
    return toResumeDate(content.suspendOf(serviceId), moment.tz(date, DATE_FORMAT, KST_TIME_ZONE)) !== null;
  }

  private async publishedToday(serviceId: string) {
    const content = await this.content.current();
    const timetables = content.timetablesOf(serviceId);
    if (timetables.status !== "published") return null;
    const now = moment(this.clock.now()).tz(KST_TIME_ZONE);
    const date = now.format(DATE_FORMAT);
    return { timetables, period: { date, weekday: now.isoWeekday(), academicPeriodName: (await content.dayOf(date)).academicPeriodName } };
  }

  private toShownDays(days: readonly ScheduleDay[], suspend: SuspendDates | null): ScheduleDay[] {
    return days.filter((d) => d.display !== "hidden").map((d) => toSuspendedDay(d, suspend));
  }

  private suspendedResult(serviceId: string, suspend: SuspendDates | null, today: moment.Moment): SmartSchedule | null {
    const resumeDate = toResumeDate(suspend, today);
    if (resumeDate === null) return null;
    return { serviceId, status: "suspended", resumeDate, from: null, selectedDate: null, days: [] };
  }

  private noDataResult(serviceId: string): SmartSchedule {
    const ticket = this.noDataThrottle.take(serviceId);
    if (ticket) {
      logger.warn({ event: "bus.schedule.no_data", serviceId, suppressed: ticket.suppressed }, "no schedule data found within 2 weeks (noData)");
    }
    return { serviceId, status: "noData", from: null, selectedDate: null, days: [] };
  }

  private weekLoader(request: WeekRequest): CachedLoader<ScheduleWeek> {
    const { serviceId, from, content } = request;
    this.dropWeeksOfOtherRevisions(content.revisionKey);
    const key = `${serviceId}:${from}:${content.revisionKey}`;
    let loader = this.weeks.get(key);
    if (!loader) {
      loader = createCachedLoader({
        name: `bus.schedule.${serviceId}:${from}`,
        ttlMs: WEEK_CACHE_TTL_MS,
        staleWindowMs: WEEK_STALE_WINDOW_MS,
        serveStale: "on-reload-failure",
        load: () => this.loadWeek(request),
      });
      this.weeks.set(key, loader);
    }
    return loader;
  }

  private dropWeeksOfOtherRevisions(revisionKey: string): void {
    if (revisionKey === this.weeksRevisionKey) return;
    this.weeksRevisionKey = revisionKey;
    this.weeks.clear();
  }

  private async loadWeek({ serviceId, from, serviceConfig, content }: WeekRequest): Promise<ScheduleWeek> {
    const monday = moment.tz(from, DATE_FORMAT, KST_TIME_ZONE);
    const served = content.timetablesOf(serviceId);
    const [overrides, patterns] = await Promise.all([
      this.repository.listOverrides(serviceId, from, monday.clone().add(6, "days").format(DATE_FORMAT)),
      served.status === "unpublished" ? this.repository.listPatterns(serviceId) : [],
    ]);
    const overrideByDate = new Map(overrides.map((o) => [o.date, o]));
    const timetables: DayTimetables = served.status === "unpublished" ? { status: "unpublished", patterns } : served;
    const serviceNotices = content.noticesOf(serviceId);
    const days: ScheduleDay[] = [];
    for (let i = 0; i < 7; i++) {
      const date = monday.clone().add(i, "days").format(DATE_FORMAT);
      const known = { serviceConfig, override: overrideByDate.get(date), timetables, serviceNotices };
      const calendarDay = needsCalendarDay(known) ? await content.dayOf(date) : null;
      const { day, conflicting } = toServiceDay(date, { ...known, calendarDay });
      if (conflicting) this.logPatternConflict(serviceId, date, conflicting);
      days.push(day);
    }
    return { serviceId, requestedFrom: null, from, days };
  }

  private logPatternConflict(serviceId: string, date: string, conflicting: readonly BusScheduleDoc[]): void {
    const ticket = this.patternConflictThrottle.take(serviceId);
    if (!ticket) return;
    logger.error(
      {
        event: "bus.schedule.pattern_conflict",
        serviceId,
        date,
        patternIds: conflicting.map((p) => p.patternId),
        served: conflicting[0]?.patternId,
        suppressed: ticket.suppressed,
      },
      "several schedule patterns apply to one date",
    );
  }
}
