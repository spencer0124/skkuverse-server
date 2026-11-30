import { z } from "zod";
import { campus } from "../../../shared/campus.wire";
import { noticeScheduleItemV2 } from "../../notices.wire";

// WHY: the status, the points and the places of the v2 detail's schedule, so the app reads one shape for both.
const { status, start, end, places } = noticeScheduleItemV2.shape;

const placesDayItem = z.object({
  notice: z.object({
    sourceId: z.string(),
    articleNo: z.number(),
    title: z.string(),
    /** WHY: the board's own name for the department that posted the notice, as the v2 list row serves it; null when the crawler stored none. */
    department: z.string().nullable(),
  }),
  /** WHY: the schedule item's or part's id within the notice, as the v2 detail's schedule serves it. */
  itemId: z.string(),
  title: z.string(),
  status,
  /** WHY: the whole occurrence that touches the date, even one that starts or ends on another day. */
  start,
  end,
  /** WHY: the entry's places in this building, in the notice's order; a place in another building lists the entry there too. */
  places: places.unwrap(),
});

export const noticePlacesDay = z.object({
  date: z.iso.date(),
  buildings: z.array(
    z.object({
      /** WHY: the building, or a facility with no number, whose campus-map sheet the places open; `code` is its displayNo. */
      building: z.object({ skkuId: z.number(), name: z.string(), code: z.string().nullable(), campus }),
      items: z.array(placesDayItem),
    }),
  ),
});

export type NoticePlacesDay = z.input<typeof noticePlacesDay>;
