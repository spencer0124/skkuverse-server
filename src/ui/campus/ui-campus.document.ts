import type { CampusBannerCarouselRaw } from "./ui-campus.schema";

export interface CampusBannersDatasetDoc {
  _id: string;
  revision: number;
  data: CampusBannerCarouselRaw;
  updatedAt: Date;
  updatedBy: string;
}

export type StoredCampusBanners = Pick<CampusBannersDatasetDoc, "revision" | "data">;
