import type { SentNotificationDoc } from "../miniapps.document";
import { toFeedEntry, toHistoryEntry, toNotificationContent, toReplayedOutcome, toSendTrace, toSentNotification } from "./miniapps-notifications.mapper";

const SENT_AT = new Date("2026-10-14T03:00:00.000Z");

const DOC: SentNotificationDoc = {
  _id: "n1",
  miniAppId: "eskara-2026",
  title_ko: "제목",
  body_ko: "본문",
  title_en: "Title",
  body_en: null,
  actionType: "route",
  actionValue: "/campus",
  sentAt: SENT_AT,
  delivery: null,
};

describe("toSentNotification", () => {
  it("writes the row in the stored key order, with delivery null and the key last", () => {
    const content = { title_ko: "제목", body_ko: "본문", title_en: "Title", body_en: null, actionType: "route", actionValue: "/campus" } as const;

    const doc = toSentNotification(content, { id: "n1", miniAppId: "eskara-2026", sentAt: SENT_AT, idempotencyKey: "retry-1" });

    expect(JSON.stringify(doc)).toBe(JSON.stringify({ ...DOC, idempotencyKey: "retry-1" }));
  });
});

describe("toNotificationContent", () => {
  it("takes the texts and the action from a row, without its id, times or delivery", () => {
    expect(toNotificationContent({ ...DOC, delivery: { sent: 1, failed: 0, cleanedUp: 0 }, idempotencyKey: "retry-1" })).toEqual({
      title_ko: "제목",
      body_ko: "본문",
      title_en: "Title",
      body_en: null,
      actionType: "route",
      actionValue: "/campus",
    });
  });

  it("leaves the action out of a row that has none", () => {
    const withoutAction: SentNotificationDoc = { ...DOC, actionType: undefined, actionValue: undefined };

    expect(toNotificationContent(withoutAction)).toEqual({ title_ko: "제목", body_ko: "본문", title_en: "Title", body_en: null });
  });
});

describe("toSentNotification with a map target", () => {
  const CONTENT = { title_ko: "제목", body_ko: "본문", title_en: "Title", body_en: null, actionType: "route", actionValue: "/campus" } as const;

  it("writes chipId and placeId after the action, before the send time", () => {
    const doc = toSentNotification({ ...CONTENT, chipId: "eskara-2026_all", placeId: "bus_stop:hssc-600th" }, { id: "n1", miniAppId: "eskara-2026", sentAt: SENT_AT, idempotencyKey: "retry-1" });

    expect(JSON.stringify(doc)).toBe(
      JSON.stringify({
        _id: "n1",
        miniAppId: "eskara-2026",
        title_ko: "제목",
        body_ko: "본문",
        title_en: "Title",
        body_en: null,
        actionType: "route",
        actionValue: "/campus",
        chipId: "eskara-2026_all",
        placeId: "bus_stop:hssc-600th",
        sentAt: SENT_AT,
        delivery: null,
        idempotencyKey: "retry-1",
      }),
    );
  });

  it("writes neither key when both are null", () => {
    const doc = toSentNotification({ ...CONTENT, chipId: null, placeId: null }, { id: "n1", miniAppId: "eskara-2026", sentAt: SENT_AT, idempotencyKey: "retry-1" });

    expect(JSON.stringify(doc)).toBe(JSON.stringify({ ...DOC, idempotencyKey: "retry-1" }));
  });

  it("takes the map target back from a row, so a repeat with another place is told apart", () => {
    expect(toNotificationContent({ ...DOC, chipId: "day1", placeId: "subway_station:hyehwa" })).toEqual({
      title_ko: "제목",
      body_ko: "본문",
      title_en: "Title",
      body_en: null,
      actionType: "route",
      actionValue: "/campus",
      chipId: "day1",
      placeId: "subway_station:hyehwa",
    });
  });
});

describe("toReplayedOutcome", () => {
  it("answers a delivered row with its counts", () => {
    expect(toReplayedOutcome({ ...DOC, delivery: { sent: 5, failed: 1, cleanedUp: 0 } })).toEqual({
      notificationId: "n1",
      delivery: { sent: 5, failed: 1, cleanedUp: 0 },
      outcome: "delivered",
    });
  });

  it.each(["not_sent", "unknown"] as const)("answers a failed row with its stored %s outcome and error", (outcome) => {
    expect(toReplayedOutcome({ ...DOC, deliveryError: { outcome, error: "boom" } })).toEqual({
      notificationId: "n1",
      delivery: null,
      outcome,
      error: "boom",
    });
  });

  it("answers unknown for a row with neither delivery nor deliveryError", () => {
    expect(toReplayedOutcome(DOC)).toEqual({
      notificationId: "n1",
      delivery: null,
      outcome: "unknown",
      error: "the first send with this Idempotency-Key has no recorded outcome yet; check the Cloud Function log for this notificationId",
    });
  });
});

describe("toSendTrace", () => {
  it("cuts the title to the log's length, says whether English was sent and names the key that signed", () => {
    expect(toSendTrace({ ...DOC, title_ko: "가".repeat(100) }, { keyId: "0123456789abcdef" })).toEqual({
      miniAppId: "eskara-2026",
      keyId: "0123456789abcdef",
      notificationId: "n1",
      title: "가".repeat(80),
      actionType: "route",
      actionValue: "/campus",
      hasEn: true,
    });
  });

  it("names no key for a send signed by none", () => {
    expect(toSendTrace(DOC, { keyId: null }).keyId).toBeNull();
  });
});

describe("toFeedEntry", () => {
  it.each([
    ["ko", "제목", "본문"],
    ["en", "Title", "본문"],
    ["zh", "제목", "본문"],
  ] as const)("serves %s as its own text, Korean where it has none", (lang, title, body) => {
    expect(toFeedEntry(DOC, lang)).toEqual({ id: "n1", title, body, sentAt: "2026-10-14T03:00:00.000Z", actionType: "route", actionValue: "/campus" });
  });
});

describe("toHistoryEntry", () => {
  it("serves null for a field the row lacks", () => {
    const legacy = { _id: "n4", miniAppId: "a", title_ko: "t", body_ko: "b", sentAt: SENT_AT } as unknown as SentNotificationDoc;

    expect(toHistoryEntry(legacy)).toEqual({
      id: "n4",
      title_ko: "t",
      body_ko: "b",
      title_en: null,
      body_en: null,
      sentAt: "2026-10-14T03:00:00.000Z",
      delivery: null,
      deliveryError: null,
      idempotencyKey: null,
    });
  });

  it("serves the Idempotency-Key a keyed row was sent with", () => {
    expect(toHistoryEntry({ ...DOC, idempotencyKey: "retry-1" }).idempotencyKey).toBe("retry-1");
  });
});

describe("toFeedEntry of a keyed row", () => {
  it("leaves the Idempotency-Key out of the public feed", () => {
    expect(toFeedEntry({ ...DOC, idempotencyKey: "retry-1" }, "ko")).not.toHaveProperty("idempotencyKey");
  });
});

describe("toFeedEntry of a row with a map target", () => {
  it("leaves chipId and placeId out of the public feed", () => {
    const entry = toFeedEntry({ ...DOC, chipId: "eskara-2026_all", placeId: "bus_stop:hssc-600th" }, "ko");

    expect(entry).toEqual(toFeedEntry(DOC, "ko"));
  });
});
