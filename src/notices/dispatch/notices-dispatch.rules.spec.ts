/**
 * Dispatch decisions over the push fields: the claim window (a KST day floor, the lease cutoff, the attempt
 * cap), the field values of a push, a skip and a release, the groups of copies one push serves, the group's
 * representative and the text a push shows, and what a cluster's earlier pushes cover: the window they count in,
 * the topics they reached per cluster and the topics a later copy still has to reach.
 * Its Mongo form is notices-dispatch.query.ts, pinned by the repository spec.
 */
import { ObjectId } from "mongodb";
import { noticesConfig } from "../notices.config";
import type { CategoryConfig, SourceConfig } from "../notices.types";
import {
  groupByClusterKey,
  selectRepresentative,
  toClaimWindow,
  toCoverageStart,
  toCoveredTopicsByCluster,
  toPushedFields,
  toPushPlan,
  toPushText,
  toReleasedFields,
  toSkippedFields,
} from "./notices-dispatch.rules";
import type { PushTabs } from "./notices-dispatch.types";

const POLICY = { maxAgeDays: 14, claimLeaseMs: 10 * 60_000, maxAttempts: 5 };

describe("toClaimWindow", () => {
  it("floors the age gate on the KST day, which is a day after the UTC one at 01:30 KST", () => {
    // Act
    const window = toClaimWindow(new Date("2026-10-19T16:30:00Z"), POLICY);

    // Assert
    expect(window.dateFloor).toBe("2026-10-06");
    expect(window.dateFloor).not.toBe("2026-10-05");
    expect(window.leaseExpiredBefore).toEqual(new Date("2026-10-19T16:20:00Z"));
    expect(window.maxAttempts).toBe(5);
  });
});

describe("toPushedFields", () => {
  it("marks pushed at the time given, releases the lease and clears the error", () => {
    // Act & Assert
    expect(toPushedFields(new Date("2026-10-19T16:30:00Z"))).toEqual({ pushedAt: new Date("2026-10-19T16:30:00Z"), dispatchClaimedAt: null, pushError: null });
  });
});

describe("toSkippedFields", () => {
  it("resolves the notice at the time given with the no-topic reason, releases the lease and clears the error", () => {
    // Act & Assert
    expect(toSkippedFields(new Date("2026-10-19T16:30:00Z"))).toEqual({
      pushedAt: new Date("2026-10-19T16:30:00Z"),
      pushSkippedReason: "no-topic",
      dispatchClaimedAt: null,
      pushError: null,
    });
  });
});

describe("toReleasedFields", () => {
  it("releases the lease and keeps the error's message, cut at 500 characters", () => {
    // Act & Assert
    expect([toReleasedFields(new Error("x".repeat(600))).pushError.length, toReleasedFields("plain").pushError]).toEqual([500, "plain"]);
  });
});

describe("selectRepresentative", () => {
  const doc = (sourceId: string) => ({ _id: new ObjectId(), sourceId });

  it("takes the lowest sourceId among members with a topic, else the first member", () => {
    // Arrange
    const members = [doc("skku-notice07"), doc("skku-main"), doc("skku-notice02")];

    // Act & Assert
    expect(selectRepresentative(members, (m) => m.sourceId !== "skku-main").sourceId).toBe("skku-notice02");
    expect(selectRepresentative(members, () => false).sourceId).toBe("skku-notice07");
  });

  it("refuses an empty group rather than sending a push for nobody", () => {
    // Act & Assert
    expect(() => selectRepresentative([], () => true)).toThrow("a push group has no members");
  });
});

describe("toPushText", () => {
  const source = (id: string, name: string): SourceConfig => ({ id, name, campus: "both", college: null, crawlAvailable: true, excludeReason: null });
  const label = (ko: string): CategoryConfig["label"] => ({ ko, en: ko });
  const tabs: PushTabs = {
    categories: [
      { id: "academic", label: label("학사"), tabMode: "fixed", sourceId: "skku-notice02" },
      { id: "dept", label: label("학과"), tabMode: "picker", sourceIds: ["arch", "bio"], maxSelection: 3 },
      { id: "library", label: label("도서관"), tabMode: "picker", sourceIds: ["lib-hssc"], maxSelection: 1 },
      { id: "event", label: label("행사"), tabMode: "fixed", sourceId: "twice" },
      { id: "general", label: label("일반"), tabMode: "picker", sourceIds: ["twice"], maxSelection: 1 },
    ],
    sourceById: new Map([
      source("skku-notice02", "성균관대_통합(학사)"),
      source("arch", "건축학과"),
      source("bio", "생명과학과(학부)"),
      source("lib-hssc", "중앙학술정보관"),
      source("twice", "두 탭 게시판"),
      source("skku-main", "학부통합(학사)"),
    ].map((entry) => [entry.id, entry])),
  };
  const textOf = (sourceId: string, title = "수강신청 안내") => toPushText({ sourceId, title }, tabs);

  it("titles a fixed tab's notice with the megaphone and the tab's name, and shows the original title as the body", () => {
    // Act & Assert
    expect(textOf("skku-notice02")).toEqual({ title: "📢 학사", body: "수강신청 안내" });
  });

  it("titles a department board's notice with the department's name, not the tab's", () => {
    // Act & Assert
    expect(textOf("arch").title).toBe("📢 건축학과");
    expect(textOf("bio").title).toBe("📢 생명과학과(학부)");
  });

  it("titles a notice of another picker's source with that picker's tab name", () => {
    // Act & Assert
    expect(textOf("lib-hssc").title).toBe("📢 도서관");
  });

  it("falls back to the source's name when no tab or more than one tab holds the source", () => {
    // Act & Assert
    expect(textOf("skku-main").title).toBe("📢 학부통합(학사)");
    expect(textOf("twice").title).toBe("📢 두 탭 게시판");
  });

  it("keeps the original title as written, spaces included", () => {
    // Act & Assert
    expect(textOf("arch", "  [모집] (1차) 서포터즈  ").body).toBe("  [모집] (1차) 서포터즈  ");
  });

  it.each(["", "   "])("refuses a notice whose title is %j rather than sending a push the function rejects", (title) => {
    // Act & Assert
    expect(() => textOf("arch", title)).toThrow("push body: the notice has no title");
  });

  it("refuses a source no tab file lists", () => {
    // Act & Assert
    expect(() => textOf("nowhere")).toThrow("push title: unknown source nowhere");
  });

  it("gives every listed source a non-empty title and body, the tab files as they ship", () => {
    // Act
    const texts = noticesConfig.sources.map((entry) => toPushText({ sourceId: entry.id, title: "공지" }, noticesConfig));

    // Assert
    expect(texts).toHaveLength(noticesConfig.sources.length);
    for (const text of texts) {
      expect(text.title).toMatch(/^📢 \S/);
      expect(text.body).toBe("공지");
    }
  });
});

describe("groupByClusterKey", () => {
  const id = (n: number) => new ObjectId(n.toString(16).padStart(24, "0"));

  it("groups the notices whose key is equal, each group in the order given, the groups in order of their first notice", () => {
    // Arrange
    const notices = [{ _id: id(3), dupOf: id(1) }, { _id: id(4), dupOf: id(4) }, { _id: id(1), dupOf: id(1) }, { _id: id(5) }];

    // Act
    const groups = groupByClusterKey(notices);

    // Assert
    expect(groups.map((group) => group.map((notice) => notice._id))).toEqual([[id(3), id(1)], [id(4)], [id(5)]]);
  });

  it("forms no group from no notices", () => {
    // Act & Assert
    expect(groupByClusterKey([])).toEqual([]);
  });
});

describe("toSkippedFields, the duplicate reason", () => {
  it("resolves the notice with the duplicate reason when the cluster already reached every board", () => {
    // Act & Assert
    expect(toSkippedFields(new Date("2026-10-19T16:30:00Z"), "duplicate")).toEqual({
      pushedAt: new Date("2026-10-19T16:30:00Z"),
      pushSkippedReason: "duplicate",
      dispatchClaimedAt: null,
      pushError: null,
    });
  });
});

describe("toCoverageStart", () => {
  it("is exactly REPOST_PUSH_AFTER_DAYS (7) days before now, to the millisecond", () => {
    // Act & Assert
    expect(toCoverageStart(new Date("2026-10-19T16:30:00.000Z"))).toEqual(new Date("2026-10-12T16:30:00.000Z"));
  });
});

describe("toCoveredTopicsByCluster", () => {
  const id = (n: number) => new ObjectId(n.toString(16).padStart(24, "0"));
  const SINCE = new Date("2026-10-12T00:00:00Z");
  const NEW = new Date("2026-10-15T00:00:00Z");
  const OLD = new Date("2026-10-01T00:00:00Z");

  it("covers a cluster's every pushed board only while its latest push is after the window's start", () => {
    // Arrange
    const copies = [
      { _id: id(1), sourceId: "skku-notice02", dupOf: id(1), pushedAt: OLD },
      { _id: id(2), sourceId: "skku-notice06", dupOf: id(1), pushedAt: NEW },
      { _id: id(3), sourceId: "skku-notice03", dupOf: id(9), pushedAt: OLD },
      { _id: id(4), sourceId: "skku-notice04", dupOf: id(8), pushedAt: SINCE },
    ];

    // Act
    const covered = toCoveredTopicsByCluster(copies, SINCE);

    // Assert
    expect([...covered]).toEqual([[id(1).toHexString(), ["category:academic", "category:scholarship"]]]);
  });

  it("unions the topics of each cluster's pushed copies, sorted, and keys a cluster by its dupOf", () => {
    // Arrange
    const copies = [
      { _id: id(2), sourceId: "skku-notice06", dupOf: id(1), pushedAt: NEW },
      { _id: id(1), sourceId: "skku-notice02", dupOf: id(1), pushedAt: OLD },
      { _id: id(3), sourceId: "skku-notice03", dupOf: id(9), pushedAt: NEW },
      { _id: id(4), sourceId: "skku-main", dupOf: id(1), pushedAt: NEW },
    ];

    // Act
    const covered = toCoveredTopicsByCluster(copies, SINCE);

    // Assert
    expect([...covered]).toEqual([
      [id(1).toHexString(), ["category:academic", "category:scholarship"]],
      [id(9).toHexString(), ["general:skku-notice03"]],
    ]);
  });

  it("keys a copy the crawler has not linked by its own id, and covers nothing for no copy", () => {
    // Act & Assert
    expect([...toCoveredTopicsByCluster([{ _id: id(5), sourceId: "skku-notice07", pushedAt: NEW }], SINCE)]).toEqual([[id(5).toHexString(), ["category:event"]]]);
    expect(toCoveredTopicsByCluster([], SINCE).size).toBe(0);
  });
});

describe("toPushPlan", () => {
  it.each([
    ["nothing covered: every topic, nothing excluded", ["a", "b"], [], { topics: ["a", "b"], excludeTopics: [] }],
    ["one covered: the others only, the covered excluded", ["a", "b"], ["a"], { topics: ["b"], excludeTopics: ["a"] }],
    ["a covered topic the group does not hold is still excluded", ["b"], ["a"], { topics: ["b"], excludeTopics: ["a"] }],
    ["all covered: nothing left to send", ["a", "b"], ["a", "b", "c"], { topics: [], excludeTopics: ["a", "b", "c"] }],
  ])("%s", (_case, topics, covered, expected) => {
    // Act & Assert
    expect(toPushPlan(topics, covered)).toEqual(expected);
  });
});
