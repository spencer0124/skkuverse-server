import type { SubwayArrivalsDoc } from "../subway.document";
import type { SubwayPlatform } from "../subway.types";

export interface PlatformArrivals {
  platform: SubwayPlatform;
  doc: SubwayArrivalsDoc;
}
