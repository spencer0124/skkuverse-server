import moment from "moment-timezone";
import { KST_TIME_ZONE } from "../../shared/time-zone.constants";
import type { NoticeDoc } from "../notices.document";
import { clusterKeyOf } from "../notices.rules";
import type { CategoryConfig } from "../notices.types";
import { buildTopics } from "../notices.topics";
import { DEPARTMENT_CATEGORY_ID, PUSH_TITLE_MARK, REPOST_PUSH_AFTER_DAYS } from "./notices-dispatch.constants";
import type { ClaimWindow, DispatchPolicy, PushedCopy, PushedFields, PushPlan, PushTabs, PushText, ReleasedFields, SkippedFields, SkipReason } from "./notices-dispatch.types";

// WHY: a push error is kept for a person to read: 500 characters hold the Cloud Function's status and message.
const MAX_PUSH_ERROR_LENGTH = 500;

/**
 * SEE: docs/decisions/0008-dispatch-age-gate-on-publication-date.md — the gate is the notice's own `date`, a KST
 * day the crawler never rewrites, so its floor is a KST day too: a UTC day would move the boundary by 9 hours.
 */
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

// WHY: a skip is resolved, so no claim takes it again, and counts no attempt. "no-topic": no board of the group has a
// topic, so nobody can be sent it. "duplicate": every board of the group is one the cluster's earlier push reached.
export function toSkippedFields(at: Date, reason: SkipReason = "no-topic"): SkippedFields {
  return { pushedAt: at, pushSkippedReason: reason, dispatchClaimedAt: null, pushError: null };
}

// WHY: a failed send releases the lease, so the next sweep retries it while attempts remain.
export function toReleasedFields(err: unknown): ReleasedFields {
  const message = err instanceof Error ? err.message : String(err);
  return { dispatchClaimedAt: null, pushError: message.slice(0, MAX_PUSH_ERROR_LENGTH) };
}

/**
 * SEE: docs/decisions/0005-notice-dispatch-content-group.md — the push links one (sourceId, articleNo): the
 * lowest sourceId among members that have a topic, so it never lands on a topic-less mirror such as skku-main.
 */
export function selectRepresentative<T extends Pick<NoticeDoc, "sourceId">>(members: readonly T[], hasTopic: (doc: T) => boolean): T {
  const representative = [...members].sort((a, b) => String(a.sourceId).localeCompare(String(b.sourceId))).find(hasTopic) ?? members[0];
  if (representative === undefined) throw new Error("a push group has no members");
  return representative;
}

const hasSource = (category: CategoryConfig, sourceId: string): boolean =>
  category.tabMode === "fixed" ? category.sourceId === sourceId : category.sourceIds.includes(sourceId);

// WHY: a department board is named by its department; any other source by its tab. A source no tab or more than one tab
// holds has no clean tab name, so it keeps its own name.
function toPushName(sourceId: string, { categories, sourceById }: PushTabs): string {
  const source = sourceById.get(sourceId);
  if (source === undefined) throw new Error(`push title: unknown source ${sourceId}`);
  const tabs = categories.filter((category) => hasSource(category, sourceId));
  const [tab] = tabs;
  if (tabs.length !== 1 || tab === undefined || tab.id === DEPARTMENT_CATEGORY_ID) return source.name;
  return tab.label.ko;
}

/**
 * QUIRK(push-function): answers 400 to an empty `title_ko` or `body_ko`, so the text is built non-empty or the send is
 * refused. WHY: umbrella ADR 0012 D1: the megaphone and the tab's name over the notice's original title, no model text.
 */
export function toPushText(notice: Pick<NoticeDoc, "sourceId" | "title">, tabs: PushTabs): PushText {
  if (notice.title.trim() === "") throw new Error("push body: the notice has no title");
  return { title: `${PUSH_TITLE_MARK} ${toPushName(notice.sourceId, tabs)}`, body: notice.title };
}

export function groupByClusterKey<T extends Pick<NoticeDoc, "_id" | "dupOf">>(notices: readonly T[]): T[][] {
  const groups = new Map<string, T[]>();
  for (const notice of notices) groups.set(clusterKeyOf(notice), [...(groups.get(clusterKeyOf(notice)) ?? []), notice]);
  return [...groups.values()];
}

/** SEE: docs/decisions/0005-notice-dispatch-content-group.md — only a push this recent covers a board. */
export function toCoverageStart(now: Date): Date {
  return new Date(now.getTime() - REPOST_PUSH_AFTER_DAYS * 86_400_000);
}

// WHY: keyed like the in-sweep groups, so a claimed group finds its cluster's covered topics by its own key. The window
// is the cluster's: while its latest push is after `since`, every board it ever pushed is covered; else none is.
export function toCoveredTopicsByCluster(copies: readonly PushedCopy[], since: Date): Map<string, string[]> {
  const clusters = new Map<string, { topics: Set<string>; latest: number }>();
  for (const copy of copies) {
    const cluster = clusters.get(clusterKeyOf(copy)) ?? { topics: new Set<string>(), latest: 0 };
    for (const topic of buildTopics(copy)) cluster.topics.add(topic);
    cluster.latest = Math.max(cluster.latest, copy.pushedAt?.getTime() ?? 0);
    clusters.set(clusterKeyOf(copy), cluster);
  }
  const inWindow = [...clusters].filter(([, { latest }]) => latest > since.getTime());
  return new Map(inWindow.map(([key, { topics }]) => [key, [...topics].sort()]));
}

// WHY: the push function drops every device on an excluded topic, also one that is on a new topic too: it already
// had the notice. The covered topics are sent whole, which is what excludes those devices.
export function toPushPlan(topics: readonly string[], coveredTopics: readonly string[]): PushPlan {
  return { topics: topics.filter((topic) => !coveredTopics.includes(topic)), excludeTopics: [...coveredTopics] };
}
