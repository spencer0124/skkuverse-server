import type { SubwayArrivalsDoc } from "../../../../src/subway/subway.document";
import type { SubwayTrackingService } from "../../../../src/subway/tracking/subway-tracking.service";
import type { RunMatcher, TrackedTickListener } from "../../../../src/subway/tracking/subway-tracking.types";
import type { PublicOf } from "../public-of";

export class FakeSubwayTrackingService implements PublicOf<SubwayTrackingService> {
  runMatcher: RunMatcher | null = null;
  tickListeners: TrackedTickListener[] = [];

  async track(): Promise<void> {}

  addTickListener(listener: TrackedTickListener): void {
    this.tickListeners.push(listener);
  }

  setRunMatcher(matcher: RunMatcher): void {
    this.runMatcher = matcher;
  }

  async findScheduledArrivals(): Promise<SubwayArrivalsDoc | null> {
    return null;
  }
}
