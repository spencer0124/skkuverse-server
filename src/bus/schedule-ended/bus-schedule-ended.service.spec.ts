/**
 * BusScheduleEndedService over a real BusScheduleService on in-memory stores: which of the given services have ended
 * (ADR 0015, D9). A published service with no period covering the KST date and none ahead has; a service between
 * two periods has not, nor has one carried from an earlier period of its kind, one whose subject has not published,
 * or one the schedule does not know. A subject whose every revision is refused, or schedule content that cannot be
 * read, keeps its services out of the answer instead of failing it, and any other fault reaches the caller.
 */
import { commuteShuttleRevision, shuttleRevision, storedShuttleFactsRepository, storedShuttleFactsService } from "../../../__tests__/helpers/bus/shuttle-facts";
import { storedScheduleContentRepository, storedScheduleContentService } from "../../../__tests__/helpers/bus/schedule-content";
import { storedCalendarRepository, storedCalendarService } from "../../../__tests__/helpers/calendar/rest-days";
import { FakeBusScheduleRepository } from "../../../__tests__/helpers/fakes/bus/bus-schedule.repository.fake";
import { asReal } from "../../../__tests__/helpers/fakes/public-of";
import type { Clock } from "../../infra/clock";
import type { BusScheduleRepository } from "../schedule/bus-schedule.repository";
import { BusScheduleService } from "../schedule/bus-schedule.service";
import { BusScheduleEndedService } from "./bus-schedule-ended.service";

// Monday 10:00 KST, the first weekday of the 2026 winter vacation: the commute pilot's last day was Friday 2026-12-18.
const AFTER_PILOT = new Date("2026-12-21T01:00:00.000Z");
// 00:30 KST on 2026-12-19, still the 18th in UTC.
const PAST_MIDNIGHT_KST = new Date("2026-12-18T15:30:00.000Z");
const IN_PILOT = new Date("2026-12-18T03:00:00.000Z");
const COMMUTE_IDS = ["commute-jeongja", "commute-jamsil"];

function scheduleAt(now: Date, revisions: Array<Record<string, any>>, calendar = storedCalendarRepository()): BusScheduleService {
  const clock: Clock = { now: () => now };
  const content = storedScheduleContentService(
    clock,
    storedScheduleContentRepository(),
    storedCalendarService(clock, calendar),
    storedShuttleFactsService(clock, storedShuttleFactsRepository(...revisions)),
  );
  return new BusScheduleService(asReal<BusScheduleRepository>(new FakeBusScheduleRepository()), content, clock);
}

const endedAt = (now: Date, revisions: Array<Record<string, any>> = []): BusScheduleEndedService => new BusScheduleEndedService(scheduleAt(now, revisions));

describe("BusScheduleEndedService.listEndedServiceIds", () => {
  it("lists a service with no period covering the date and none ahead", async () => {
    // Arrange
    const service = endedAt(AFTER_PILOT, [commuteShuttleRevision("jeongja")]);

    // Act
    const ended = await service.listEndedServiceIds(["commute-jeongja"]);

    // Assert
    expect([...ended]).toEqual(["commute-jeongja"]);
  });

  it("leaves out a service while a period covers the date", async () => {
    // Arrange
    const service = endedAt(IN_PILOT, [commuteShuttleRevision("jeongja")]);

    // Act
    const ended = await service.listEndedServiceIds(["commute-jeongja"]);

    // Assert
    expect([...ended]).toEqual([]);
  });

  it("leaves out a service between two periods, the next one ahead", async () => {
    // Arrange
    const service = endedAt(AFTER_PILOT, [commuteShuttleRevision("jeongja", { nextStartsOn: "2027-03-02" })]);

    // Act
    const ended = await service.listEndedServiceIds(["commute-jeongja"]);

    // Assert
    expect([...ended]).toEqual([]);
  });

  it("lists a service once the KST date is past its last period, though the UTC date is not", async () => {
    // Arrange
    const service = endedAt(PAST_MIDNIGHT_KST, [commuteShuttleRevision("jeongja")]);

    // Act
    const ended = await service.listEndedServiceIds(["commute-jeongja"]);

    // Assert
    expect([...ended]).toEqual(["commute-jeongja"]);
  });

  it("lists only the requested services that have ended: not one carried from an earlier period, not an unpublished or unknown one", async () => {
    // Arrange
    const service = endedAt(AFTER_PILOT, [shuttleRevision("shuttle.campus"), commuteShuttleRevision("jeongja")]);

    // Act
    const ended = await service.listEndedServiceIds(["campus-inja", "commute-jeongja", "commute-jamsil", "fasttrack-inja", "no-such-service"]);

    // Assert
    expect([...ended]).toEqual(["commute-jeongja"]);
  });

  it("lists none while no subject has published", async () => {
    // Arrange
    const service = endedAt(AFTER_PILOT);

    // Act
    const ended = await service.listEndedServiceIds(COMMUTE_IDS);

    // Assert
    expect([...ended]).toEqual([]);
  });

  it("keeps a service whose subject has every revision refused, and lists another that has ended", async () => {
    // Arrange
    const refused = shuttleRevision("shuttle.campus");
    refused.facts.periods[0].timetables[0].patterns[0].runs[0].time = "25:00";
    const service = endedAt(AFTER_PILOT, [refused, commuteShuttleRevision("jeongja")]);

    // Act
    const ended = await service.listEndedServiceIds(["campus-inja", "commute-jeongja"]);

    // Assert
    expect([...ended]).toEqual(["commute-jeongja"]);
  });

  it("lists none while the schedule content is unavailable, rather than fail the caller's list", async () => {
    // Arrange
    const calendar = storedCalendarRepository();
    calendar.restDaysDataset = null;
    const service = new BusScheduleEndedService(scheduleAt(AFTER_PILOT, [commuteShuttleRevision("jeongja")], calendar));

    // Act
    const ended = await service.listEndedServiceIds(["commute-jeongja"]);

    // Assert
    expect([...ended]).toEqual([]);
  });

  it("lets a fault that is not the schedule's own 503 reach the caller", async () => {
    // Arrange
    const schedule = scheduleAt(AFTER_PILOT, []);
    jest.spyOn(schedule, "hasEnded").mockRejectedValue(new Error("boom"));
    const service = new BusScheduleEndedService(schedule);

    // Act & Assert
    await expect(service.listEndedServiceIds(["commute-jeongja"])).rejects.toThrow("boom");
  });
});
