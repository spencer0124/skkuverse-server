/** docs/decisions/0015-campus-shuttles.md */
import { campusTermVersions, commuteTermVersions, shuttleTermVersion, storedShuttleFactsRepository, storedShuttleFactsService } from "../../../__tests__/helpers/bus/shuttle-facts";
import { storedScheduleContentRepository, storedScheduleContentService } from "../../../__tests__/helpers/bus/schedule-content";
import { storedCalendarRepository, storedCalendarService } from "../../../__tests__/helpers/calendar/rest-days";
import { FakeBusScheduleRepository } from "../../../__tests__/helpers/fakes/bus/bus-schedule.repository.fake";
import { asReal } from "../../../__tests__/helpers/fakes/public-of";
import type { Clock } from "../../infra/clock";
import type { BusScheduleRepository } from "../schedule/bus-schedule.repository";
import { BusScheduleService } from "../schedule/bus-schedule.service";
import { BusScheduleEndedService } from "./bus-schedule-ended.service";

const AFTER_PILOT = new Date("2026-12-21T01:00:00.000Z");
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
    const service = endedAt(AFTER_PILOT, commuteTermVersions("jeongja"));

    const ended = await service.listEndedServiceIds(["commute-jeongja"]);

    expect([...ended]).toEqual(["commute-jeongja"]);
  });

  it("leaves out a fixed-term service while a record covers the date", async () => {
    const service = endedAt(IN_PILOT, commuteTermVersions("jeongja"));

    const ended = await service.listEndedServiceIds(["commute-jeongja"]);

    expect([...ended]).toEqual([]);
  });

  it("leaves out a fixed-term service between two records, the next one ahead", async () => {
    const service = endedAt(AFTER_PILOT, [...commuteTermVersions("jeongja", { nextStartsOn: "2027-03-02" })]);

    const ended = await service.listEndedServiceIds(["commute-jeongja"]);

    expect([...ended]).toEqual([]);
  });

  it("lists a fixed-term service once the KST date is past its last record, though the UTC date is not", async () => {
    const service = endedAt(PAST_MIDNIGHT_KST, commuteTermVersions("jeongja"));

    const ended = await service.listEndedServiceIds(["commute-jeongja"]);

    expect([...ended]).toEqual(["commute-jeongja"]);
  });

  it("lists only the requested services that have ended: not a continuous one whose term has no record, nor an unpublished or unknown one", async () => {
    const service = endedAt(AFTER_PILOT, [...campusTermVersions(), ...commuteTermVersions("jeongja")]);

    const ended = await service.listEndedServiceIds(["campus-inja", "commute-jeongja", "commute-jamsil", "fasttrack-inja", "no-such-service"]);

    expect([...ended]).toEqual(["commute-jeongja"]);
  });

  it("lists none while no subject has published", async () => {
    const service = endedAt(AFTER_PILOT);

    const ended = await service.listEndedServiceIds(COMMUTE_IDS);

    expect([...ended]).toEqual([]);
  });

  it("keeps a service whose subject cannot say its term, and lists another that has ended", async () => {
    const unreadable = { ...shuttleTermVersion("shuttle.campus", { year: 2026, kind: "semester2" }), version: "1" };
    const service = endedAt(AFTER_PILOT, [unreadable, ...commuteTermVersions("jeongja")]);

    const ended = await service.listEndedServiceIds(["campus-inja", "commute-jeongja"]);

    expect([...ended]).toEqual(["commute-jeongja"]);
  });

  it("keeps a fixed-term service whose term's every version is refused, since its own timetable answers 503", async () => {
    const [pilot] = commuteTermVersions("jeongja");
    pilot!.facts.services[0].timetable[0].runs[0].time = "25:00";
    const service = endedAt(IN_PILOT, [pilot!]);

    const ended = await service.listEndedServiceIds(["commute-jeongja"]);

    expect([...ended]).toEqual([]);
  });

  it("lists none while the schedule content is unavailable, rather than fail the caller's list", async () => {
    const calendar = storedCalendarRepository();
    calendar.restDaysDataset = null;
    const service = new BusScheduleEndedService(scheduleAt(AFTER_PILOT, commuteTermVersions("jeongja"), calendar));

    const ended = await service.listEndedServiceIds(["commute-jeongja"]);

    expect([...ended]).toEqual([]);
  });

  it("lets a fault that is not the schedule's own 503 reach the caller", async () => {
    const schedule = scheduleAt(AFTER_PILOT, []);
    jest.spyOn(schedule, "hasEnded").mockRejectedValue(new Error("boom"));
    const service = new BusScheduleEndedService(schedule);

    await expect(service.listEndedServiceIds(["commute-jeongja"])).rejects.toThrow("boom");
  });
});
