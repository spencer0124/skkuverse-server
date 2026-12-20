import { Injectable } from "@nestjs/common";
import { AppError } from "../../http/app.error";
import { BusScheduleService } from "../schedule/bus-schedule.service";

@Injectable()
export class BusScheduleEndedService {
  constructor(private readonly schedule: BusScheduleService) {}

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
