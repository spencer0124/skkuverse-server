import type { DeliveryCounts, DeliveryError, SentNotificationDoc } from "../../../../src/miniapps/miniapps.document";
import type { MiniappsNotificationsRepository } from "../../../../src/miniapps/notifications/miniapps-notifications.repository";
import type { PublicOf } from "../public-of";

export class FakeMiniappsNotificationsRepository implements PublicOf<MiniappsNotificationsRepository> {
  notifications: SentNotificationDoc[] = [];
  failWith: Error | null = null;
  keyIndexMissing = false;

  async onModuleInit(): Promise<void> {}

  async claimSentNotification(doc: SentNotificationDoc): Promise<boolean> {
    this.fail();
    const { miniAppId, idempotencyKey } = doc;
    const held = !this.keyIndexMissing && idempotencyKey !== undefined && this.notifications.some((row) => row.miniAppId === miniAppId && row.idempotencyKey === idempotencyKey);
    if (held) return false;
    this.notifications.push({ ...doc });
    return true;
  }

  async findSentNotificationByIdempotencyKey(miniAppId: string, idempotencyKey: string): Promise<SentNotificationDoc | null> {
    this.fail();
    return this.notifications.find((row) => row.miniAppId === miniAppId && row.idempotencyKey === idempotencyKey) ?? null;
  }

  async recordDelivery(id: string, delivery: DeliveryCounts): Promise<void> {
    this.fail();
    this.update(id, { delivery });
  }

  async recordDeliveryFailure(id: string, deliveryError: DeliveryError): Promise<void> {
    this.fail();
    this.update(id, { deliveryError });
  }

  async listSentNotifications(miniAppId: string, limit: number): Promise<SentNotificationDoc[]> {
    this.fail();
    return this.notifications
      .filter((doc) => doc.miniAppId === miniAppId)
      .sort((a, b) => b.sentAt.getTime() - a.sentAt.getTime())
      .slice(0, limit);
  }

  private update(id: string, fields: Partial<SentNotificationDoc>): void {
    const doc = this.notifications.find((row) => row._id === id);
    if (doc) Object.assign(doc, fields);
  }

  private fail(): void {
    if (this.failWith) throw this.failWith;
  }
}
