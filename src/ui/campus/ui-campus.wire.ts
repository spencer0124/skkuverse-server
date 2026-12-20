import { z } from "zod";
import { bannerCarousel } from "../ui.wire";

export const campusSheet = z.object({
  minAppVersion: z.string(),
  sections: z.array(bannerCarousel),
});

export type CampusSheet = z.input<typeof campusSheet>;
