import { Injectable } from "@nestjs/common";
import { AppError } from "../../http/app.error";
import { BusScheduleService } from "../schedule/bus-schedule.service";

@Injectable()
export class BusScheduleNotPostedService {
  constructor(private readonly schedule: BusScheduleService) {}

  async listNotPostedServiceIds(serviceIds: readonly string[]): Promise<ReadonlySet<string>> {
    const notPosted = await Promise.all([...new Set(serviceIds)].map(async (serviceId) => ((await this.isNotPosted(serviceId)) ? [serviceId] : [])));
    return new Set(notPosted.flat());
  }

  private async isNotPosted(serviceId: string): Promise<boolean> {
    try {
      return await this.schedule.isTimetableNotPosted(serviceId);
    } catch (err) {
      if (err instanceof AppError && err.httpStatus === 503) return false;
      throw err;
    }
  }
}
