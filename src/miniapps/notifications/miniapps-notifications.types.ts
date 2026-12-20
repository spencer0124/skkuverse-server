import type { LinkActionType } from "../../shared/link-action.wire";
import type { SendOutcome } from "./miniapps-notifications.wire";

export interface SendTrace {
  miniAppId: string;
  keyId: string | null;
  notificationId: string;
  title: string;
  actionType?: LinkActionType;
  actionValue?: string;
  hasEn: boolean;
}

export type SendResult = { problems: string[] } | { retryAfterSeconds: number } | SendOutcome;
