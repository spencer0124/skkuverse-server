import type { DeliveryCounts, SentNotificationDoc } from "../../../../src/miniapps/miniapps.document";
import type { MiniappsNotificationsClient } from "../../../../src/miniapps/notifications/miniapps-notifications.client";
import type { PublicOf } from "../public-of";

export class FakeMiniappsNotificationsClient implements PublicOf<MiniappsNotificationsClient> {
  answer: DeliveryCounts | Error = { sent: 0, failed: 0, cleanedUp: 0 };
  sent: SentNotificationDoc[] = [];

  async sendPush(doc: SentNotificationDoc): Promise<DeliveryCounts> {
    this.sent.push(doc);
    if (this.answer instanceof Error) throw this.answer;
    return { ...this.answer };
  }
}
