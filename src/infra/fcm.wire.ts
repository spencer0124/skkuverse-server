import { z } from "zod";
import { linkActionType } from "../shared/link-action.wire";

export const pushPlaceKind = z.enum(["skku_building", "event", "bus_stop", "subway_station"]);

const PUSH_PLACE_ID_PATTERN = new RegExp(`^(?:(?:${pushPlaceKind.options.join("|")}):)?[a-z0-9-]{1,128}$`);

export const noticePushPayload = z.object({
  type: z.literal("notice"),
  noticeId: z.string(),
  topics: z.array(z.string()),
  excludeTopics: z.array(z.string()).optional(),
  title_ko: z.string(),
  body_ko: z.string(),
  title_en: z.string().nullable(),
  body_en: z.string().nullable(),
  sourceId: z.string().optional(),
  articleNo: z.string().optional(),
  category: z.string().optional(),
});

export const miniAppPushPayload = z.object({
  type: z.literal("miniapp"),
  miniAppId: z.string(),
  notificationId: z.string(),
  title_ko: z.string(),
  body_ko: z.string(),
  title_en: z.string().nullable(),
  body_en: z.string().nullable(),
  actionType: linkActionType.optional(),
  actionValue: z.string().optional(),
  chipId: z.string().optional(),
  placeId: z.string().regex(PUSH_PLACE_ID_PATTERN).optional(),
});

export const pushPayload = z.discriminatedUnion("type", [noticePushPayload, miniAppPushPayload]);

export type NoticePushPayload = z.input<typeof noticePushPayload>;

export type MiniAppPushPayload = z.input<typeof miniAppPushPayload>;

export type PushPayload = z.input<typeof pushPayload>;
