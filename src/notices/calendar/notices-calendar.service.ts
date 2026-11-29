import { Injectable } from "@nestjs/common";
import { Clock } from "../../infra/clock";
import type { NoticeDoc } from "../notices.document";
import type { NoticeScheduleItem } from "../notices.wire";
import { isExportable, toCalendar } from "./notices-calendar.rules";

@Injectable()
export class NoticesCalendarService {
  constructor(private readonly clock: Clock) {}

  exportCalendar(notice: Pick<NoticeDoc, "_id" | "dupOf" | "sourceUrl">, schedule: readonly NoticeScheduleItem[] | null): string | null {
    const events = schedule?.filter(isExportable) ?? [];
    return events.length > 0 ? toCalendar(notice, events, this.clock.now()) : null;
  }
}
