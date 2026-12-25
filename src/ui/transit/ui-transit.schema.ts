import { z } from "zod";
import { isHex6 } from "../../infra/color";
import { campus } from "../../shared/campus.wire";
import { linkActionType } from "../../shared/link-action.wire";
import { findRepeatedId } from "../ui.rules";
import { localizedText, slug } from "../ui.schema";
import { TRANSIT_LAYOUT_VERSION } from "./ui-transit.constants";
import type { StoredTransitLayout } from "./ui-transit.document";
import { toTransitItemId } from "./ui-transit.rules";

const transitIconFile = z.strictObject({
  type: slug.describe("The drawing: shuttle, village, subway or taxi"),
  color: z.string().refine(isHex6, "must be six hex digits with no #").describe("The label's color, six hex digits with no #"),
  text: localizedText.describe("The short label beside the name"),
});

const busGroupReferenceFile = z.strictObject({ kind: z.literal("bus"), groupId: z.string().describe("A bus group of the server's code, which gives the card its texts: campus, commute, hssc, jongro07 and so on. Each group stands on the tab exactly once") });
const busItemFile = busGroupReferenceFile.extend({ mark: localizedText.optional().describe("One line in the warning color on this bus card, over the \"timetable not posted\" one; nothing ends it, so delete it yourself when it is over") });
const subwayItemFile = z.strictObject({ kind: z.literal("subway"), stationId: z.string().describe("A subway station of the server's code, which gives the card its name and lines; `list station-pin` shows them all. Each campus station stands on the tab exactly once") });
const rowFileFields = { id: slug.describe("For a link or a group: an id of your own, once on the tab"), title: localizedText.describe("For a link or a group: its name"), subtitle: localizedText.optional().describe("For a link or a group: the small line under its name"), icon: transitIconFile.describe("For a link or a group: its icon") };
const linkItemFile = z.strictObject({ kind: z.literal("link"), ...rowFileFields, actionType: linkActionType.describe("For a link, what a tap opens: miniapp, a mini app; external, the phone's browser; webview, a page inside the app; route, a screen of the app"), actionValue: z.string().describe("For a link: the mini app's id, the web address, or the screen's path; for route, a screen that every installed version has") });

const transitChildFile = z.discriminatedUnion("kind", [busItemFile, subwayItemFile, linkItemFile], {
  error: "a group holds only bus, subway or link items",
});

const transitGroupFile = z.strictObject({
  kind: z.literal("group"),
  ...rowFileFields,
  initialState: z.enum(["collapsed", "expanded"]).describe("For a group: whether it starts closed or open"),
  visibleWith: busGroupReferenceFile.optional().describe("For a group: shown only while this bus group of the same section is; always when left out"),
  items: z.array(transitChildFile).min(1).describe("For a group: the cards inside it"),
});

const transitItemFile = z.discriminatedUnion("kind", [busItemFile, subwayItemFile, linkItemFile, transitGroupFile]);

const transitSectionFile = z.strictObject({
  type: z.literal("item_list"),
  id: slug.describe("Names the section; once on the tab"),
  title: localizedText.optional().describe("A heading over the section; none when left out"),
  campus: campus.optional().describe("Shows the section only to riders whose campus is this one, hssc or nsc; to all when left out"),
  items: z.array(transitItemFile).min(1).describe("The cards, from top to bottom; to reorder the tab, move whole items here"),
});

type TransitSectionRaw = z.output<typeof transitSectionFile>;
const childrenOf = (item: TransitSectionRaw["items"][number]) => (item.kind === "group" ? item.items : []);

export const transitLayoutFile = z
  .strictObject({ version: z.literal(TRANSIT_LAYOUT_VERSION).describe("The form of this file, not of its content: leave it as it is"), sections: z.array(transitSectionFile).describe("Drawn from top to bottom") })
  .superRefine((layout, ctx) => {
    const repeatedSection = findRepeatedId(layout.sections.map((section, i) => ({ id: section.id, path: ["sections", i, "id"] })));
    const repeatedItem = findRepeatedId(
      layout.sections.flatMap((section, sectionIndex) =>
        section.items.flatMap((item, itemIndex) => {
          const path = ["sections", sectionIndex, "items", itemIndex];
          return [{ id: toTransitItemId(item), path }, ...childrenOf(item).map((child, k) => ({ id: toTransitItemId(child), path: [...path, "items", k] }))];
        }),
      ),
    );
    if (repeatedSection) ctx.addIssue({ code: "custom", path: repeatedSection.path, message: `duplicate section id "${repeatedSection.id}"` });
    if (repeatedItem) ctx.addIssue({ code: "custom", path: repeatedItem.path, message: `item "${repeatedItem.id}" is placed more than once` });
  });

export type TransitLayoutRaw = z.output<typeof transitLayoutFile>;
export type TransitItemRaw = TransitSectionRaw["items"][number];

export const storedTransitLayout = z.object({ revision: z.int().positive(), data: transitLayoutFile }) satisfies z.ZodType<StoredTransitLayout>;
