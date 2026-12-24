import { z } from "zod";
import { homeLayoutFile } from "../../src/ui/home/ui-home.schema";
import type { Json, JsonObject, Slice } from "./kind";

const isCarousel = (section: JsonObject): boolean => section.type === "banner_carousel";
const sectionsOf = (layout: Json): JsonObject[] => ((layout as JsonObject | null)?.sections ?? []) as JsonObject[];
const carouselAt = (layout: Json): number => sectionsOf(layout).findIndex(isCarousel);
const placeOf = ({ type, id }: JsonObject): JsonObject => ({ type: type ?? null, id: id ?? null });

function withSections(layout: Json, sections: JsonObject[]): Json {
  return { ...(layout as JsonObject), sections };
}

const [carousel, tileGrid, miniAppFeed] = homeLayoutFile.shape.sections.element.options;

/** The home tab's first banner carousel, cut out of the layout that places it. */
export const bannersOfHome: Slice = {
  isWhole: true,
  list: (layout) => sectionsOf(layout).filter(isCarousel).slice(0, 1).map((value) => ({ name: "", value })),
  put: (layout, { value }) => {
    const [sections, at] = [sectionsOf(layout), carouselAt(layout)];
    if (value === null) return withSections(layout, sections.filter((_, i) => i !== at));
    return withSections(layout, at === -1 ? [value as JsonObject, ...sections] : sections.map((section, i) => (i === at ? (value as JsonObject) : section)));
  },
  locate: (layout, [root, index, ...path]) => (root === "sections" && index === carouselAt(layout) ? { name: "", path } : null),
  schemaOf: () => carousel,
};

/** The rest of the layout, with only the type and id of that carousel to mark its place. */
export const sectionsOfHome: Slice = {
  isWhole: true,
  list: (layout) => {
    if (layout === null) return [];
    const at = carouselAt(layout);
    return [{ name: "", value: withSections(layout, sectionsOf(layout).map((section, i) => (i === at ? placeOf(section) : section))) }];
  },
  put: (layout, { value }) => {
    const banners = sectionsOf(layout)[carouselAt(layout)];
    return withSections(
      value,
      sectionsOf(value).map((section) => (banners !== undefined && isCarousel(section) && section.id === banners.id ? banners : section)),
    );
  },
  locate: (_layout, path) => ({ name: "", path }),
  schemaOf: () =>
    z.strictObject({
      version: homeLayoutFile.shape.version,
      sections: z.array(z.union([z.strictObject({ type: carousel.shape.type, id: carousel.shape.id }), tileGrid, miniAppFeed])),
    }),
};
