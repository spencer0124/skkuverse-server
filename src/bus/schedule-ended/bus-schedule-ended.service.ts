import { Injectable } from "@nestjs/common";
import { AppError } from "../../http/app.error";
import { BusScheduleService } from "../schedule/bus-schedule.service";

@Injectable()
export class BusScheduleEndedService {
  constructor(private readonly schedule: BusScheduleService) {}

  // WHY: a list leaves a service out only on a published period saying it ended (ADR 0015, D9). An unreadable
  // schedule content or a refused subject keeps it listed: its own timetable answers 503, and failing the list would
  // fail the home tab for it.
  async listEndedServiceIds(serviceIds: readonly string[]): Promise<ReadonlySet<string>> {
    const ended = await Promise.all([...new Set(serviceIds)].map(async (serviceId) => ((await this.hasEnded(serviceId)) ? [serviceId] : [])));
    return new Set(ended.flat());
  }

  private async hasEnded(serviceId: string): Promise<boolean> {
    try {
      return await this.schedule.hasEnded(serviceId);
    } catch (err) {
      if (err instanceof AppError && err.httpStatus === 503) return false;
      throw err;
    }
  }
}
