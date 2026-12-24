import { z } from "zod";
import { isMediaUrl } from "../infra/media-url";
import { linkActionType } from "../shared/link-action.wire";
import { MAX_ASPECT_RATIO, MAX_AUTO_ROTATE_SEC, MIN_ASPECT_RATIO, MIN_AUTO_ROTATE_SEC } from "./ui.constants";

const SLUG_RE = /^[a-z0-9_-]+$/;
const OFFSET_RE = /(Z|[+-]\d{2}:\d{2})$/;

const nonBlankText = z.string().refine((text) => text.trim() !== "", "must be non-blank text");
const instant = z
  .string()
  .regex(OFFSET_RE, "must be an ISO 8601 time with an explicit offset")
  .refine((text) => !Number.isNaN(Date.parse(text)), "is not a valid time");

export const localizedText = z.strictObject({ ko: nonBlankText.describe("In Korean"), en: nonBlankText.optional().describe("In English; the Korean when left out"), zh: nonBlankText.optional().describe("In Chinese; the English, or the Korean, when left out") });
export const slug = z.string().regex(SLUG_RE, "must be a slug");
export const mediaUrl = z.string().refine(isMediaUrl, "must be an object on the media bucket");

export const bannerImageFile = z
  .strictObject({
    type: z.literal("image"),
    id: slug.describe("Names the banner in the analytics: a-z, 0-9, - and _, never reused for another banner"),
    imageUrl: mediaUrl.describe("The picture, on media.skkuverse.com, cropped to aspectRatio by the app: 2160 px wide is enough for home, 2400 x 400 for campus. Upload it first, under a name never used before"),
    alt: localizedText.describe("What a screen reader says for the picture"),
    actionType: linkActionType.optional().describe("What a tap opens: miniapp, a mini app; external, the phone's browser; webview, a page inside the app; route, a screen of the app. Leave it and actionValue out for a banner that opens nothing"),
    actionValue: z.string().optional().describe("The mini app's id, the web address, or the screen's path; for route, a screen that every installed version has"),
    startAt: instant.optional().describe("When it starts to show, as 2026-12-24T09:00:00+09:00; from now when left out"),
    endAt: instant.optional().describe("When it stops showing: to show it through the 5th, write the 6th at T00:00:00+09:00; never when left out"),
  })
  .refine((image) => (image.actionType === undefined) === (image.actionValue === undefined), {
    path: [],
    message: "needs both actionType and actionValue, or neither",
  })
  .refine((image) => !image.startAt || !image.endAt || Date.parse(image.startAt) < Date.parse(image.endAt), {
    path: [],
    message: "startAt must be before endAt",
  });

const isAutoRotateSec = (sec: number): boolean => sec === 0 || (sec >= MIN_AUTO_ROTATE_SEC && sec <= MAX_AUTO_ROTATE_SEC);

export const carouselFields = {
  type: z.literal("banner_carousel"),
  id: slug.describe("Names the carousel in the analytics; leave it as it is"),
  aspectRatio: z.number().min(MIN_ASPECT_RATIO).max(MAX_ASPECT_RATIO).describe("Width divided by height of every picture; the campus tab's is 6"),
  autoRotateSec: z
    .int()
    .refine(isAutoRotateSec, `must be 0 (off) or a whole number from ${MIN_AUTO_ROTATE_SEC} to ${MAX_AUTO_ROTATE_SEC}`)
    .describe("Seconds each picture stays; 0 never turns"),
};

export type BannerImageRaw = z.output<typeof bannerImageFile>;
