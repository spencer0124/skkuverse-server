import type { StopCall } from "../../../../src/shared/call.types";
import type { SubwayArrivalsService } from "../../../../src/subway/arrivals/subway-arrivals.service";
import type { PublicOf } from "../public-of";

export class FakeSubwayArrivalsService implements PublicOf<SubwayArrivalsService> {
  callsByPlatform = new Map<string, StopCall[]>();
  reads: string[] = [];

  async findStationArrivals(): Promise<null> {
    return null;
  }

  async listPlatformCalls(platformId: string): Promise<StopCall[]> {
    this.reads.push(platformId);
    return this.callsByPlatform.get(platformId) ?? [];
  }
}
