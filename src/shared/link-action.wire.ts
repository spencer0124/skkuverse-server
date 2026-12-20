import { z } from "zod";

export const linkActionType = z.enum(["miniapp", "external", "webview", "route"]);

export const linkAction = z.object({ actionType: linkActionType, actionValue: z.string() });

export type LinkActionType = z.input<typeof linkActionType>;
export type LinkAction = z.input<typeof linkAction>;
