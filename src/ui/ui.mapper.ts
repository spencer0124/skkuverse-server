import { pick } from "../infra/i18n";
import type { I18n, SupportedLang } from "../infra/types";
import { toServedActionValue } from "../shared/link-action.util";
import { isBannerShowing } from "./ui.rules";
import type { BannerImageRaw } from "./ui.schema";
import type { BannerCarousel } from "./ui.wire";

type BannerItem = BannerCarousel["items"][number];

interface BannerCarouselRaw extends Omit<BannerCarousel, "items"> {
  items: ReadonlyArray<BannerImageRaw | { type: "default" }>;
}

export function toLocalizedText(text: I18n, lang: SupportedLang): string {
  return pick(text, lang) ?? text.ko;
}

function toBannerImage(image: BannerImageRaw, lang: SupportedLang): BannerItem {
  const { actionType, actionValue } = image;
  const action = actionType === undefined || actionValue === undefined ? {} : { actionType, actionValue: toServedActionValue(actionType, actionValue) };
  return { type: "image", id: image.id, imageUrl: image.imageUrl, alt: toLocalizedText(image.alt, lang), ...action };
}

export function toBannerCarousel(carousel: BannerCarouselRaw, lang: SupportedLang, now: Date): BannerCarousel {
  const items = carousel.items.flatMap((item): BannerItem[] => {
    if (item.type === "default") return [{ type: "default" }];
    return isBannerShowing(item, now) ? [toBannerImage(item, lang)] : [];
  });
  return {
    type: "banner_carousel",
    id: carousel.id,
    aspectRatio: carousel.aspectRatio,
    autoRotateSec: carousel.autoRotateSec,
    items,
  };
}
