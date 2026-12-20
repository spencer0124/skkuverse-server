/**
 * BusScheduleEndedService over a real BusScheduleService on in-memory stores: which of the given services have ended
 * (ADR 0015, D9). A fixed-term service whose term records state dates, none covering the KST date and none ahead, has;
 * one between two records has not, nor has a continuous service, even while its term has no record, one whose subject
 * has not published, or one the schedule does not know. A term no version of which reads, or schedule content that
 * cannot be read, keeps its services out of the answer instead of failing it, and any other fault reaches the caller.
 */
import { campusTermVersions, commuteTermVersions, shuttleTermVersion, storedShuttleFactsRepository, storedShuttleFactsService } from "../../../__tests__/helpers/bus/shuttle-facts";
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
  it("lists a fixed-term service with no record covering the date and none ahead", async () => {
    // Arrange
    const service = endedAt(AFTER_PILOT, commuteTermVersions("jeongja"));

    // Act
    const ended = await service.listEndedServiceIds(["commute-jeongja"]);

    // Assert
    expect([...ended]).toEqual(["commute-jeongja"]);
  });

  it("leaves out a fixed-term service while a record covers the date", async () => {
    // Arrange
    const service = endedAt(IN_PILOT, commuteTermVersions("jeongja"));

    // Act
    const ended = await service.listEndedServiceIds(["commute-jeongja"]);

    // Assert
    expect([...ended]).toEqual([]);
  });

  it("leaves out a fixed-term service between two records, the next one ahead", async () => {
    // Arrange
    const service = endedAt(AFTER_PILOT, [...commuteTermVersions("jeongja", { nextStartsOn: "2027-03-02" })]);

    // Act
    const ended = await service.listEndedServiceIds(["commute-jeongja"]);

    // Assert
    expect([...ended]).toEqual([]);
  });

  it("lists a fixed-term service once the KST date is past its last record, though the UTC date is not", async () => {
    // Arrange
    const service = endedAt(PAST_MIDNIGHT_KST, commuteTermVersions("jeongja"));

    // Act
    const ended = await service.listEndedServiceIds(["commute-jeongja"]);

    // Assert
    expect([...ended]).toEqual(["commute-jeongja"]);
  });

  it("lists only the requested services that have ended: not a continuous one whose term has no record, nor an unpublished or unknown one", async () => {
    // Arrange
    const service = endedAt(AFTER_PILOT, [...campusTermVersions(), ...commuteTermVersions("jeongja")]);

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

  it("keeps a service whose subject cannot say its term, and lists another that has ended", async () => {
    // Arrange
    const unreadable = { ...shuttleTermVersion("shuttle.campus", { year: 2026, kind: "semester2" }), version: "1" };
    const service = endedAt(AFTER_PILOT, [unreadable, ...commuteTermVersions("jeongja")]);

    // Act
    const ended = await service.listEndedServiceIds(["campus-inja", "commute-jeongja"]);

    // Assert
    expect([...ended]).toEqual(["commute-jeongja"]);
  });

  it("keeps a fixed-term service whose term's every version is refused, since its own timetable answers 503", async () => {
    // Arrange
    const [pilot] = commuteTermVersions("jeongja");
    pilot!.facts.services[0].timetable[0].runs[0].time = "25:00";
    const service = endedAt(IN_PILOT, [pilot!]);

    // Act
    const ended = await service.listEndedServiceIds(["commute-jeongja"]);

    // Assert
    expect([...ended]).toEqual([]);
  });

  it("lists none while the schedule content is unavailable, rather than fail the caller's list", async () => {
    // Arrange
    const calendar = storedCalendarRepository();
    calendar.restDaysDataset = null;
    const service = new BusScheduleEndedService(scheduleAt(AFTER_PILOT, commuteTermVersions("jeongja"), calendar));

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
