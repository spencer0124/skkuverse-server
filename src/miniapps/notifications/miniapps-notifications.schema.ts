import { z } from "zod";
import { miniAppPushPayload, pushPlaceKind } from "../../infra/fcm.wire";

export const idempotencyKeyHeader = z
  .string()
  .regex(/^[A-Za-z0-9_-]{1,128}$/, { error: "Idempotency-Key must be 1-128 characters of A-Z, a-z, 0-9, _ and -" });

const CHIP_ID_MESSAGE = "chipId must be 1-64 characters of a-z, 0-9, _ and -, starting with a letter or digit";
const PLACE_ID_MESSAGE = `placeId must be [<kind>:]<id>, kind one of ${pushPlaceKind.options.join(", ")} and id 1-128 characters of a-z, 0-9 and -`;

const isPushPlaceId = (value: string): boolean => miniAppPushPayload.shape.placeId.safeParse(value).success;

/** WHY: a null key is no key, as for the English texts. */
export const pushMapTarget = z.object({
  chipId: z.string({ error: CHIP_ID_MESSAGE }).regex(/^[a-z0-9][a-z0-9_-]{0,63}$/, { error: CHIP_ID_MESSAGE }).nullish(),
  placeId: z.string({ error: PLACE_ID_MESSAGE }).refine(isPushPlaceId, { error: PLACE_ID_MESSAGE }).nullish(),
});

export type PushMapTarget = z.output<typeof pushMapTarget>;
