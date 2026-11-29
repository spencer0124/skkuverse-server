/**
 * NoticesCalendarService over a fixed clock: the exportable items a notice's schedule holds become one iCalendar text
 * stamped at that instant, one VEVENT each, and a schedule that is null, empty or holds only items dated by a range of
 * days exports nothing, which the routes answer with 404.
 */
import { ObjectId } from "mongodb";
import type { Clock } from "../../infra/clock";
import type { NoticeScheduleItem } from "../notices.wire";
import { NoticesCalendarService } from "./notices-calendar.service";

const NOW = new Date("2026-11-22T03:00:00.000Z");
const clock: Clock = { now: () => NOW };
const NOTICE = { _id: new ObjectId("66a1b2c3d4e5f6a7b8c9d0e1"), dupOf: new ObjectId("6a5ed9e520097db8672d2097"), sourceUrl: "https://www.skku.edu/x" };

const item = (extra: Partial<NoticeScheduleItem>): NoticeScheduleItem => ({ id: "D1", title: "신청", status: "scheduled", start: { date: "2026-11-02" }, occurrences: [], omittedCount: 0, ...extra });
const RANGE = item({ id: "D9", title: "결과 발표", start: { date: "2026-12-01", latest: "2026-12-10" } });

let service: NoticesCalendarService;

beforeEach(() => {
  service = new NoticesCalendarService(clock);
});

describe("NoticesCalendarService.exportCalendar", () => {
  it("writes the exportable items as one VEVENT each, stamped at the clock's instant", () => {
    // Act
    const calendar = service.exportCalendar(NOTICE, [item({}), item({ id: "D2", title: "설명회" }), RANGE]);

    // Assert
    expect(calendar?.match(/^UID:.*$/gm)).toEqual(["UID:6a5ed9e520097db8672d2097-D1@skkuverse", "UID:6a5ed9e520097db8672d2097-D2@skkuverse"]);
    expect(calendar).toContain("DTSTAMP:20261122T030000Z\r\n");
    expect(calendar?.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
  });

  it.each([
    ["a schedule the notice does not have", null],
    ["an empty schedule", []],
    ["a schedule whose only item is dated by a range of days", [RANGE]],
  ])("exports nothing for %s", (_case, schedule) => {
    // Act & Assert
    expect(service.exportCalendar(NOTICE, schedule)).toBeNull();
  });
});
