import moment from "moment-timezone";
import { KST_TIME_ZONE } from "../../shared/time-zone.constants";
import type { NoticeDoc } from "../notices.document";
import { clusterKeyOf } from "../notices.rules";
import type { CategoryConfig } from "../notices.types";
import { DEPARTMENT_CATEGORY_ID, MAX_TOPICS_PER_PUSH, PUSH_TITLE_MARK, REPOST_PUSH_AFTER_DAYS } from "./notices-dispatch.constants";
import type { ClaimWindow, DispatchPolicy, PushedCopy, PushedFields, PushPlan, PushTabs, PushText, ReleasedFields, SkippedFields, SkipReason } from "./notices-dispatch.types";

const MAX_PUSH_ERROR_LENGTH = 500;

export function toClaimWindow(now: Date, policy: Pick<DispatchPolicy, "maxAgeDays" | "claimLeaseMs" | "maxAttempts">): ClaimWindow {
  return {
    dateFloor: moment(now).tz(KST_TIME_ZONE).subtract(policy.maxAgeDays, "days").format("YYYY-MM-DD"),
    leaseExpiredBefore: new Date(now.getTime() - policy.claimLeaseMs),
    maxAttempts: policy.maxAttempts,
  };
}

export function toPushedFields(at: Date): PushedFields {
  return { pushedAt: at, dispatchClaimedAt: null, pushError: null };
}

export function toSkippedFields(at: Date, reason: SkipReason = "no-topic"): SkippedFields {
  return { pushedAt: at, pushSkippedReason: reason, dispatchClaimedAt: null, pushError: null };
}

export function toReleasedFields(err: unknown): ReleasedFields {
  const message = err instanceof Error ? err.message : String(err);
  return { dispatchClaimedAt: null, pushError: message.slice(0, MAX_PUSH_ERROR_LENGTH) };
}

export function selectRepresentative<T extends Pick<NoticeDoc, "sourceId">>(members: readonly T[], hasTopic: (doc: T) => boolean): T {
  const representative = [...members].sort((a, b) => String(a.sourceId).localeCompare(String(b.sourceId))).find(hasTopic) ?? members[0];
  if (representative === undefined) throw new Error("a push group has no members");
  return representative;
}

const hasSource = (category: CategoryConfig, sourceId: string): boolean =>
  category.tabMode === "fixed" ? category.sourceId === sourceId : category.sourceIds.includes(sourceId);

const toTopic = (category: CategoryConfig, sourceId: string): string => (category.tabMode === "fixed" ? `category:${category.id}` : `${category.id}:${sourceId}`);

export function buildTopics(notice: Partial<Pick<NoticeDoc, "sourceId">> | null | undefined, categories: readonly CategoryConfig[]): string[] {
  const sourceId = notice?.sourceId;
  if (!sourceId) return [];
  const topics = categories.filter((category) => hasSource(category, sourceId)).map((category) => toTopic(category, sourceId));
  return [...new Set(topics)].slice(0, MAX_TOPICS_PER_PUSH);
}

export function toFixedCategoryId(topics: readonly string[], categories: readonly CategoryConfig[]): string | undefined {
  const reached = categories.filter((category) => category.tabMode === "fixed" && topics.includes(toTopic(category, category.sourceId)));
  return reached.length === 1 ? reached[0]?.id : undefined;
}

function toPushName(sourceId: string, { categories, sourceById }: PushTabs): string {
  const source = sourceById.get(sourceId);
  if (source === undefined) throw new Error(`push title: unknown source ${sourceId}`);
  const tabs = categories.filter((category) => hasSource(category, sourceId));
  const [tab] = tabs;
  if (tabs.length !== 1 || tab === undefined || tab.id === DEPARTMENT_CATEGORY_ID) return source.name;
  return tab.label.ko;
}

export function toPushText(notice: Pick<NoticeDoc, "sourceId" | "title">, tabs: PushTabs): PushText {
  if (notice.title.trim() === "") throw new Error("push body: the notice has no title");
  return { title: `${PUSH_TITLE_MARK} ${toPushName(notice.sourceId, tabs)}`, body: notice.title };
}

export function groupByClusterKey<T extends Pick<NoticeDoc, "_id" | "dupOf">>(notices: readonly T[]): T[][] {
  const groups = new Map<string, T[]>();
  for (const notice of notices) groups.set(clusterKeyOf(notice), [...(groups.get(clusterKeyOf(notice)) ?? []), notice]);
  return [...groups.values()];
}

export function toCoverageStart(now: Date): Date {
  return new Date(now.getTime() - REPOST_PUSH_AFTER_DAYS * 86_400_000);
}

export function toCoveredTopicsByCluster(copies: readonly PushedCopy[], since: Date, categories: readonly CategoryConfig[]): Map<string, string[]> {
  const clusters = new Map<string, { topics: Set<string>; latest: number }>();
  for (const copy of copies) {
    const cluster = clusters.get(clusterKeyOf(copy)) ?? { topics: new Set<string>(), latest: 0 };
    for (const topic of buildTopics(copy, categories)) cluster.topics.add(topic);
    cluster.latest = Math.max(cluster.latest, copy.pushedAt?.getTime() ?? 0);
    clusters.set(clusterKeyOf(copy), cluster);
  }
  const inWindow = [...clusters].filter(([, { latest }]) => latest > since.getTime());
  return new Map(inWindow.map(([key, { topics }]) => [key, [...topics].sort()]));
}

export function toPushPlan(topics: readonly string[], coveredTopics: readonly string[]): PushPlan {
  return { topics: topics.filter((topic) => !coveredTopics.includes(topic)), excludeTopics: [...coveredTopics] };
}
