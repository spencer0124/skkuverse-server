import { Injectable } from "@nestjs/common";
import type { ObjectId } from "mongodb";
import { BuildingPlaceDisplayService } from "../../building/place/display/building-place-display.service";
import type { PlaceDisplay } from "../../building/place/display/building-place-display.types";
import { Clock } from "../../infra/clock";
import logger from "../../infra/logger";
import { createLogThrottle } from "../../shared/log-throttle.util";
import { issuePaths } from "../../shared/zod-list.util";
import type { NoticeScheduleItemV2 } from "../notices.wire";
import type { NoticeDoc } from "../notices.document";
import { NOTICES_SCHEDULE_LOG_INTERVAL_MS } from "./notices-schedule.constants";
import { toEntriesIn, toEntryPlaceIds, toPlaceIds, toScheduleItems, toWindowEntry } from "./notices-schedule.mapper";
import { storedSchedule, type ScheduleItem } from "./notices-schedule.schema";
import type { ScheduleWindowEntry } from "./notices-schedule.types";

@Injectable()
export class NoticesScheduleService {
  private readonly unparsedThrottle = createLogThrottle(NOTICES_SCHEDULE_LOG_INTERVAL_MS, () => this.clock.now().getTime());

  constructor(
    private readonly clock: Clock,
    private readonly places: BuildingPlaceDisplayService,
  ) {}

  async describeSchedule(notice: Pick<NoticeDoc, "_id" | "schedule">): Promise<NoticeScheduleItemV2[] | null> {
    const items = this.parseSchedule(notice);
    if (items.length === 0) return null;
    const placeIds = toPlaceIds(items);
    const displays = placeIds.length > 0 ? await this.describePlaces(notice._id, placeIds) : [];
    return toScheduleItems(items, placeIds, displays);
  }

  // WHY: unlike the detail, a window grouped by building shows nothing without building, so a failed read rejects.
  async describeWindow(schedules: ReadonlyArray<readonly ScheduleItem[]>, from: string, to: string): Promise<ScheduleWindowEntry[][]> {
    const windows = schedules.map((items) => toEntriesIn(items, from, to));
    const placeIds = toEntryPlaceIds(windows.flat());
    const [displays, sheets] = placeIds.length > 0 ? await Promise.all([this.places.describePlaces(placeIds), this.places.describePlaceSheets(placeIds)]) : [[], []];
    return windows.map((entries) => entries.map((entry) => toWindowEntry(entry, { placeIds, displays, sheets })));
  }

  parseSchedule({ _id, schedule }: Pick<NoticeDoc, "_id" | "schedule">): ScheduleItem[] {
    if (schedule === undefined || schedule === null) return [];
    const parsed = storedSchedule.safeParse(schedule);
    if (parsed.success) return parsed.data.items;
    const ticket = this.unparsedThrottle.take(_id.toHexString());
    if (ticket) {
      logger.warn({ event: "notices.schedule.unparsed", noticeId: _id.toHexString(), paths: issuePaths(parsed.error), ...ticket }, "Notice schedule left out: it does not match the schedule schema");
    }
    return [];
  }

  // WHY: place names are an enrichment, as on the screen: a failed building read shows each place's words, not a 500.
  private async describePlaces(noticeId: ObjectId, placeIds: string[]): Promise<Array<PlaceDisplay | null>> {
    try {
      return await this.places.describePlaces(placeIds);
    } catch (err) {
      logger.warn({ event: "notices.schedule.places_unavailable", noticeId: noticeId.toHexString(), err }, "Notice schedule places shown as written: building could not name them");
      return [];
    }
  }
}
