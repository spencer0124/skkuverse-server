/**
 * The topic mapping the push dispatch sends to: a source's fixed tab and the picker tabs that list it, under
 * TOPIC_CAP, Firestore's `array-contains-any` limit that the push Cloud Function enforces; and back, the one fixed
 * tab a push's topics reach.
 */
import { buildTopics, TOPIC_CAP, toFixedCategoryId } from "../../../src/notices/notices.topics";

describe("TOPIC_CAP", () => {
  it("is 30, Firestore's array-contains-any limit", () => {
    // Assert
    expect(TOPIC_CAP).toBe(30);
  });
});

describe("buildTopics", () => {
  it("names a fixed tab's source as category:<tab>", () => {
    // Act & Assert
    expect(buildTopics({ sourceId: "skku-notice02" })).toEqual(["category:academic"]);
  });

  it("names a picker tab's source as <tab>:<source>", () => {
    // Act & Assert
    expect(buildTopics({ sourceId: "lib-hssc" })).toEqual(["library:lib-hssc"]);
  });

  it("returns no topic for a source no tab lists, a missing source or no document", () => {
    // Act & Assert
    expect([buildTopics({ sourceId: "skku-main" }), buildTopics({}), buildTopics(null), buildTopics(undefined)]).toEqual([[], [], [], []]);
  });
});

describe("toFixedCategoryId", () => {
  it.each([
    ["no topic: none", [], undefined],
    ["one fixed tab: its id", ["category:recruitment"], "recruitment"],
    ["one fixed tab among picker topics: its id", ["dept:biz-undergrad", "category:scholarship", "general:skku-notice08"], "scholarship"],
    ["two fixed tabs: none", ["category:academic", "category:event"], undefined],
    ["picker topics only: none", ["library:lib-hssc", "general:skku-notice03"], undefined],
    ["a fixed-looking topic no tab defines: none", ["category:dept"], undefined],
  ] as const)("%s", (_case, topics, expected) => {
    // Act & Assert
    expect(toFixedCategoryId(topics)).toBe(expected);
  });
});
