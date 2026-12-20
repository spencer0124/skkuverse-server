import { noticesConfig } from "./notices.config";
import type { CategoryConfig, CategoryFixed } from "./notices.types";

// Firestore's `array-contains-any` accepts at most this many values.
const TOPIC_CAP = 30;

interface NoticeForTopic {
  sourceId?: string;
}

function fixedTopicOf(category: CategoryFixed): string {
  return `category:${category.id}`;
}

function topicOf(category: CategoryConfig, sourceId: string): string | undefined {
  if (category.tabMode === "fixed") return category.sourceId === sourceId ? fixedTopicOf(category) : undefined;
  if (category.tabMode === "picker" && Array.isArray(category.sourceIds) && category.sourceIds.includes(sourceId)) {
    return `${category.id}:${sourceId}`;
  }
  return undefined;
}

function buildTopics(noticeDoc: NoticeForTopic | null | undefined): string[] {
  const sourceId = noticeDoc?.sourceId;
  if (!sourceId || typeof sourceId !== "string") return [];

  const out = new Set<string>();
  for (const category of noticesConfig.categories) {
    const topic = topicOf(category, sourceId);
    if (topic !== undefined) out.add(topic);
    if (out.size >= TOPIC_CAP) break;
  }
  return Array.from(out);
}

function toFixedCategoryId(topics: readonly string[]): string | undefined {
  const reached = noticesConfig.categories.filter((category) => category.tabMode === "fixed" && topics.includes(fixedTopicOf(category)));
  return reached.length === 1 ? reached[0]?.id : undefined;
}

export { buildTopics, TOPIC_CAP, toFixedCategoryId };
