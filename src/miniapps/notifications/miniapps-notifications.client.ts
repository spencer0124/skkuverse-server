import { Injectable } from "@nestjs/common";
import { postToFcmFunction } from "../../infra/fcm";
import type { MiniAppPushPayload } from "../../infra/fcm.wire";
import type { DeliveryCounts, SentNotificationDoc } from "../miniapps.document";

@Injectable()
export class MiniappsNotificationsClient {
  async sendPush(doc: SentNotificationDoc): Promise<DeliveryCounts> {
    const res = await postToFcmFunction(this.toPayload(doc));
    return { sent: Number(res.sent ?? 0), failed: Number(res.failed ?? 0), cleanedUp: Number(res.cleanedUp ?? 0) };
  }

  private toPayload(doc: SentNotificationDoc): MiniAppPushPayload {
    const { miniAppId, _id: notificationId, title_ko, body_ko, title_en, body_en, actionType, actionValue, chipId, placeId } = doc;
    return {
      type: "miniapp",
      miniAppId,
      notificationId,
      title_ko,
      body_ko,
      title_en,
      body_en,
      ...(actionType ? { actionType } : {}),
      ...(actionValue ? { actionValue } : {}),
      ...(chipId ? { chipId } : {}),
      ...(placeId ? { placeId } : {}),
    };
  }
}
