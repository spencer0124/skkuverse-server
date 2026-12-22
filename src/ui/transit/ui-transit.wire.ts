import { z } from "zod";
import { campus } from "../../shared/campus.wire";
import { linkActionType } from "../../shared/link-action.wire";

/** `type` is an open glyph name. */
const transitIcon = z.object({ type: z.string(), color: z.string(), text: z.string() });

const transitAction = z.object({ actionType: linkActionType, actionValue: z.string() });

const rowFields = { id: z.string(), title: z.string(), subtitle: z.string().nullable(), action: transitAction };

/**
 * one character in the request language, drawn in an outlined circle; `color`, six hex digits with no `#`,
 * is the outline's and the text's so it may be darker than the line's `color`.
 */
const lineMarker = z.object({ text: z.string(), color: z.string() });

/** a line's display data; `color` is six hex digits, no `#`. */
const transitLine = z.object({ code: z.string(), name: z.string(), color: z.string(), marker: lineMarker });

/**
 * `mark` is a short line drawn on the card in the request language, null when there is none. It is the line the
 * layout writes under this item; with none written it is the not-posted line, while the school has not posted the
 * group's timetable yet. A written line wins over the not-posted one.
 */
const busTransitItem = z.object({ kind: z.literal("bus"), groupId: z.string(), ...rowFields, mark: z.string().nullable(), icon: transitIcon });
/** one physical station; a marker per line in `lines` takes the place of the icon. */
const subwayTransitItem = z.object({ kind: z.literal("subway"), stationId: z.string(), ...rowFields, lines: z.array(transitLine).min(1) });
const linkTransitItem = z.object({ kind: z.literal("link"), ...rowFields, icon: transitIcon });

/**
 * a tap on a group folds or unfolds it, so it has no `action`; `initialState` is how it first draws, and
 * its children never hold a group.
 */
const groupTransitItem = z.object({
  kind: z.literal("group"),
  id: z.string(),
  title: z.string(),
  subtitle: z.string().nullable(),
  icon: transitIcon,
  initialState: z.enum(["collapsed", "expanded"]),
  items: z.array(z.discriminatedUnion("kind", [busTransitItem, subwayTransitItem, linkTransitItem])).min(1),
});

/** `kind` names the referent and gates which build draws the item; `action` alone says where a tap goes. */
const transitItem = z.discriminatedUnion("kind", [busTransitItem, subwayTransitItem, linkTransitItem, groupTransitItem]);

/**
 * a null title draws no header above the section. With no `campus` the section belongs to both campuses.
 */
const transitSection = z.object({
  type: z.literal("item_list"),
  id: z.string(),
  title: z.string().nullable(),
  campus: campus.optional(),
  items: z.array(transitItem),
});

export const transitLayout = z.object({ version: z.int(), sections: z.array(transitSection) });

export type TransitLayout = z.input<typeof transitLayout>;
