import { z } from "zod";
import { hexColor } from "../../shared/color.wire";

const busGroupCard = z.object({
  groupId: z.string(),
  card: z.object({
    label: z.string(),
    themeColor: hexColor,
    iconType: z.string(),
    busTypeText: z.string(),
    subtitle: z.string().nullable(),
  }),
  action: z.object({
    route: z.enum(["/bus/realtime", "/bus/schedule"]),
    groupId: z.string(),
  }),
});

/** WHY: frozen; GET /ui/home/transit supersedes it. */
export const transitList = z.array(busGroupCard);

export const transitListMeta = z.object({ busListCount: z.int() });

export type TransitList = z.input<typeof transitList>;
export type TransitListMeta = z.input<typeof transitListMeta>;
