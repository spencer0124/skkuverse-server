import type { MiniAppRegistry } from "../miniapps.types";

export type PushSender = { miniAppId: string; keyId: string | null; registry: Pick<MiniAppRegistry, "isKnownMiniAppTarget"> };
