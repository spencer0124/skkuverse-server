import { z } from "zod";
import { linkActionType } from "../../shared/link-action.wire";
import { findRepeatedId } from "../ui.rules";
import { bannerImageFile, carouselFields, localizedText, mediaUrl, slug } from "../ui.schema";
import type { StoredHomeLayout } from "./ui-home.document";
import { BUNDLED_GAME_IDS, DEFAULT_MINIAPP_FEED_LIMIT, HOME_LAYOUT_VERSION, MAX_MINIAPP_FEED_LIMIT, MIN_MINIAPP_FEED_LIMIT } from "./ui-home.constants";

const tileIconFile = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("emoji"), emoji: z.string().describe("For kind emoji: exactly one emoji") }),
  z.strictObject({ kind: z.literal("media"), url: mediaUrl.describe("For kind media: a picture on media.skkuverse.com, uploaded first") }),
]);

const linkFields = { title: localizedText.describe("Only for a link: its name under the icon"), icon: tileIconFile.describe("Only for a link: its picture"), actionType: linkActionType.describe("Only for a link, what a tap opens: miniapp, a mini app; external, the phone's browser; webview, a page inside the app; route, a screen of the app"), actionValue: z.string().describe("Only for a link: the mini app's id, the web address, or the screen's path; for route, a screen that every installed version has") };

const registeredTileId = slug.describe(`For a miniapp or a game, its id in 'list mini-app' or 'list game', or a game the app carries itself (${BUNDLED_GAME_IDS.join(", ")}), which gives the tile its name and icon; for a link, a new id of your own, never reused. Once on the whole screen`);

const tileFile = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("miniapp"), id: registeredTileId }),
  z.strictObject({ kind: z.literal("game"), id: registeredTileId }),
  z.strictObject({ kind: z.literal("link"), id: registeredTileId, ...linkFields }),
]);

const homeCarousel = z
  .strictObject({
    ...carouselFields,
    items: z.array(z.discriminatedUnion("type", [bannerImageFile, z.strictObject({ type: z.literal("default") })])).min(1).describe("Shown in this order; an item with only the type default is the app's own banner"),
  })
  .refine((carousel) => carousel.items.filter((item) => item.type === "default").length <= 1, {
    path: [],
    message: "may place the default banner once",
  });

const SECTION_ID_TEXT = "Names the section in the analytics; one id once on the screen";

const tileGridFile = z.strictObject({ type: z.literal("tile_grid"), id: slug.describe(SECTION_ID_TEXT), title: localizedText.optional().describe("A heading over the section; none when left out"), tiles: z.array(tileFile).min(1).describe("Drawn four to a row, in this order; the first four of the first grid repeat the map's own shortcuts") });

const miniAppFeedFile = z.strictObject({
  type: z.literal("miniapp_feed"),
  id: slug.describe(SECTION_ID_TEXT),
  miniAppId: z.string().describe("For a miniapp_feed: the mini app whose latest notifications the section lists"),
  title: localizedText.optional().describe("A heading over the section; none when left out"),
  limit: z.int().min(MIN_MINIAPP_FEED_LIMIT).max(MAX_MINIAPP_FEED_LIMIT).default(DEFAULT_MINIAPP_FEED_LIMIT).describe(`For a miniapp_feed: how many it lists, ${MIN_MINIAPP_FEED_LIMIT} to ${MAX_MINIAPP_FEED_LIMIT}; ${DEFAULT_MINIAPP_FEED_LIMIT} when left out`),
});

const section = z.discriminatedUnion("type", [homeCarousel, tileGridFile, miniAppFeedFile]);

export const homeLayoutFile = z
  .strictObject({ version: z.literal(HOME_LAYOUT_VERSION).describe("The form of this file, not of its content: leave it as it is"), sections: z.array(section) })
  .superRefine((layout, ctx) => {
    const repeatedId = findRepeatedId(layout.sections.flatMap(sectionIds));
    const repeatedTile = findRepeatedId(layout.sections.flatMap(tileIds));
    if (repeatedId) ctx.addIssue({ code: "custom", path: repeatedId.path, message: `duplicate id "${repeatedId.id}"` });
    if (repeatedTile) ctx.addIssue({ code: "custom", path: repeatedTile.path, message: `tile "${repeatedTile.id}" is placed more than once` });
  });

export type HomeLayoutRaw = z.output<typeof homeLayoutFile>;

export const storedHomeLayout = z.object({ revision: z.int().positive(), data: homeLayoutFile }) satisfies z.ZodType<StoredHomeLayout>;
type SectionRaw = HomeLayoutRaw["sections"][number];
export type TileRaw = Extract<SectionRaw, { type: "tile_grid" }>["tiles"][number];

type LocatedId = { id: string; path: Array<string | number> };

function sectionIds(raw: SectionRaw, sectionIndex: number): LocatedId[] {
  const own = { id: raw.id, path: ["sections", sectionIndex, "id"] };
  if (raw.type !== "banner_carousel") return [own];
  const images = raw.items.flatMap((item, j) => (item.type === "image" ? [{ id: item.id, path: ["sections", sectionIndex, "items", j, "id"] }] : []));
  return [own, ...images];
}

function tileIds(raw: SectionRaw, sectionIndex: number): LocatedId[] {
  return raw.type === "tile_grid" ? raw.tiles.map((t, j) => ({ id: t.id, path: ["sections", sectionIndex, "tiles", j, "id"] })) : [];
}
