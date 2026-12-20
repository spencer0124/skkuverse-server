import { z } from "zod";
import { campus } from "../../../shared/campus.wire";
import { noticeScheduleItemV2 } from "../../notices.wire";

const { status, places, occurrences } = noticeScheduleItemV2.shape;

const placesNotice = z.object({
  sourceId: z.string(),
  articleNo: z.number(),
  title: z.string(),
  department: z.string().nullable(),
});

const placesItem = z.object({
  notice: placesNotice,
  itemId: z.string(),
  title: z.string(),
  status,
  /** The entry's places in this building, in the notice's order; a place in another building lists the entry there too. */
  places: places.unwrap(),
  /** Every occurrence that touches the window, in time order, each whole even when it runs outside the window. */
  occurrences: occurrences.min(1),
  /** The entries of other notices that announce the same event, in posting order; empty when none does. */
  foldedNotices: z.array(z.object({ notice: placesNotice, itemId: z.string() })),
});

export const noticePlacesWindow = z.object({
  /** The window's first and last day, both included, in Asia/Seoul. */
  from: z.iso.date(),
  to: z.iso.date(),
  buildings: z.array(
    z.object({
      /** `code` is the building's displayNo. */
      building: z.object({ skkuId: z.number(), name: z.string(), code: z.string().nullable(), campus }),
      items: z.array(placesItem),
    }),
  ),
});

export type NoticePlacesWindow = z.input<typeof noticePlacesWindow>;
