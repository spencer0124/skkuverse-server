import { z } from "zod";
import { campus } from "../../../shared/campus.wire";
import { noticeScheduleItemV2 } from "../../notices.wire";

// WHY: the status, the places and the occurrences of the v2 detail's schedule, so the app reads one shape for both.
const { status, places, occurrences } = noticeScheduleItemV2.shape;

const placesNotice = z.object({
  sourceId: z.string(),
  articleNo: z.number(),
  title: z.string(),
  /** WHY: the board's own name for the department that posted the notice, as the v2 list row serves it; null when the crawler stored none. */
  department: z.string().nullable(),
});

const placesItem = z.object({
  notice: placesNotice,
  /** WHY: the schedule item's or part's id within the notice, as the v2 detail's schedule serves it. */
  itemId: z.string(),
  title: z.string(),
  status,
  /** WHY: the entry's places in this building, in the notice's order; a place in another building lists the entry there too. */
  places: places.unwrap(),
  /** WHY: every occurrence that touches the window, in time order, each whole even when it runs outside the window. */
  occurrences: occurrences.min(1),
  /** WHY: the entries of other notices that announce the same event this entry does, in posting order; empty when none does. */
  foldedNotices: z.array(z.object({ notice: placesNotice, itemId: z.string() })),
});

export const noticePlacesWindow = z.object({
  /** WHY: the window's first and last day, both included, in Asia/Seoul. */
  from: z.iso.date(),
  to: z.iso.date(),
  buildings: z.array(
    z.object({
      /** WHY: the building, or a facility with no number, whose campus-map sheet the places open; `code` is its displayNo. */
      building: z.object({ skkuId: z.number(), name: z.string(), code: z.string().nullable(), campus }),
      items: z.array(placesItem),
    }),
  ),
});

export type NoticePlacesWindow = z.input<typeof noticePlacesWindow>;
