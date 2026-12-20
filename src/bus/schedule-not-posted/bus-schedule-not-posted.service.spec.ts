/**
 * BusScheduleNotPostedService over a real BusScheduleService on in-memory stores: which of the given services show
 * today's term as not posted (ADR 0015, D9), for the home card's mark. A continuous service whose term has no record
 * does, on any weekday, a weekend included; one whose term has a record does not, nor does a fixed-term service,
 * one whose subject has not published, or one the schedule does not know. A term no version of which reads, or
 * schedule content that cannot be read, keeps a service out of the answer instead of failing it, and any other fault
 * reaches the caller.
 */
import { campusTermVersions, commuteTermVersions, shuttleTermVersion, storedShuttleFactsRepository, storedShuttleFactsService } from "../../../__tests__/helpers/bus/shuttle-facts";
import { storedScheduleContentRepository, storedScheduleContentService } from "../../../__tests__/helpers/bus/schedule-content";
import { storedCalendarRepository, storedCalendarService } from "../../../__tests__/helpers/calendar/rest-days";
import { FakeBusScheduleRepository } from "../../../__tests__/helpers/fakes/bus/bus-schedule.repository.fake";
import { asReal } from "../../../__tests__/helpers/fakes/public-of";
import type { Clock } from "../../infra/clock";
import type { BusScheduleRepository } from "../schedule/bus-schedule.repository";
import { BusScheduleService } from "../schedule/bus-schedule.service";
import { BusScheduleNotPostedService } from "./bus-schedule-not-posted.service";

// Monday 10:00 KST, the first weekday of the 2026 winter vacation, whose campus timetable the fixtures do not hold.
const WINTER_MONDAY = new Date("2026-12-21T01:00:00.000Z");
const WINTER_SUNDAY = new Date("2026-12-27T01:00:00.000Z");
const SEMESTER_THURSDAY = new Date("2026-12-17T01:00:00.000Z");
// 00:30 KST on 2026-12-19, still the 18th in UTC: the first day of the winter vacation.
const PAST_MIDNIGHT_KST = new Date("2026-12-18T15:30:00.000Z");
const CAMPUS_IDS = ["campus-inja", "campus-jain"];

function scheduleAt(now: Date, versions: Array<Record<string, any>>, calendar = storedCalendarRepository()): BusScheduleService {
  const clock: Clock = { now: () => now };
  const content = storedScheduleContentService(
    clock,
    storedScheduleContentRepository(),
    storedCalendarService(clock, calendar),
    storedShuttleFactsService(clock, storedShuttleFactsRepository(...versions)),
  );
  return new BusScheduleService(asReal<BusScheduleRepository>(new FakeBusScheduleRepository()), content, clock);
}

const notPostedAt = (now: Date, versions: Array<Record<string, any>> = campusTermVersions()): BusScheduleNotPostedService =>
  new BusScheduleNotPostedService(scheduleAt(now, versions));

describe("BusScheduleNotPostedService.listNotPostedServiceIds", () => {
  it.each([
    ["a weekday", WINTER_MONDAY],
    ["a Sunday", WINTER_SUNDAY],
    ["the first day of the term, by the KST date", PAST_MIDNIGHT_KST],
  ])("lists a continuous service whose term has no record, on %s", async (_name, now) => {
    // Act
    const notPosted = await notPostedAt(now).listNotPostedServiceIds(CAMPUS_IDS);

    // Assert
    expect([...notPosted]).toEqual(CAMPUS_IDS);
  });

  it("leaves out a continuous service while its term has a record", async () => {
    // Act
    const notPosted = await notPostedAt(SEMESTER_THURSDAY).listNotPostedServiceIds(CAMPUS_IDS);

    // Assert
    expect([...notPosted]).toEqual([]);
  });

  it("lists only the requested services: not a fixed-term service, an unpublished one or an unknown one", async () => {
    // Arrange
    const service = notPostedAt(WINTER_MONDAY, [...campusTermVersions(), ...commuteTermVersions("jeongja")]);

    // Act
    const notPosted = await service.listNotPostedServiceIds(["campus-inja", "commute-jeongja", "commute-jamsil", "fasttrack-inja", "no-such-service"]);

    // Assert
    expect([...notPosted]).toEqual(["campus-inja"]);
  });

  it("lists none while no subject has published, since the stored timetable serves", async () => {
    // Act
    const notPosted = await notPostedAt(WINTER_MONDAY, []).listNotPostedServiceIds(CAMPUS_IDS);

    // Assert
    expect([...notPosted]).toEqual([]);
  });

  it("keeps a service whose subject cannot say its term out of the answer", async () => {
    // Arrange
    const unreadable = { ...shuttleTermVersion("shuttle.campus", { year: 2026, kind: "semester2" }), version: "1" };

    // Act
    const notPosted = await notPostedAt(WINTER_MONDAY, [unreadable]).listNotPostedServiceIds(CAMPUS_IDS);

    // Assert
    expect([...notPosted]).toEqual([]);
  });

  it("lists none while the schedule content is unavailable, rather than fail the caller's list", async () => {
    // Arrange
    const calendar = storedCalendarRepository();
    calendar.restDaysDataset = null;
    const service = new BusScheduleNotPostedService(scheduleAt(WINTER_MONDAY, campusTermVersions(), calendar));

    // Act
    const notPosted = await service.listNotPostedServiceIds(CAMPUS_IDS);

    // Assert
    expect([...notPosted]).toEqual([]);
  });

  it("lets a fault that is not the schedule's own 503 reach the caller", async () => {
    // Arrange
    const schedule = scheduleAt(WINTER_MONDAY, []);
    jest.spyOn(schedule, "isTimetableNotPosted").mockRejectedValue(new Error("boom"));
    const service = new BusScheduleNotPostedService(schedule);

    // Act & Assert
    await expect(service.listNotPostedServiceIds(CAMPUS_IDS)).rejects.toThrow("boom");
  });
});
