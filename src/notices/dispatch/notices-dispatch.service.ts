import { Injectable } from "@nestjs/common";
import { Clock } from "../../infra/clock";
import config from "../../infra/config";
import logger from "../../infra/logger";
import { noticesConfig } from "../notices.config";
import type { NoticeDoc } from "../notices.document";
import { clusterKeyOf } from "../notices.rules";
import { NoticesDispatchClient } from "./notices-dispatch.client";
import { NoticesDispatchRepository } from "./notices-dispatch.repository";
import { DUPLICATE_PUSH, MAX_TOPICS_PER_PUSH } from "./notices-dispatch.constants";
import {
  buildTopics,
  groupByClusterKey,
  selectRepresentative,
  toClaimWindow,
  toCoverageStart,
  toCoveredTopicsByCluster,
  toPushedFields,
  toPushPlan,
  toReleasedFields,
  toSkippedFields,
} from "./notices-dispatch.rules";
import type { DispatchOutcome, DispatchPolicy, PushPlan, SkipReason } from "./notices-dispatch.types";
import type { SweepSummary } from "./notices-dispatch.wire";

interface SweepTally {
  sent: number;
  failed: number;
  skippedNoTopics: number;
  skippedDuplicate: number;
  cfCalls: number;
  sentGroups: number;
}

@Injectable()
export class NoticesDispatchService {
  private sweepInFlight = false;

  constructor(
    private readonly repository: NoticesDispatchRepository,
    private readonly client: NoticesDispatchClient,
    private readonly clock: Clock,
  ) {}

  async sweepPending(triggerSource: string, policy: Partial<DispatchPolicy> = {}): Promise<SweepSummary> {
    if (this.sweepInFlight) {
      return { status: "in-progress", source: triggerSource, processed: 0, sent: 0, failed: 0, skippedNoTopics: 0, cfCalls: 0, dedupedDocs: 0 };
    }
    this.sweepInFlight = true;
    const startedAt = this.clock.now().getTime();
    try {
      const { maxAgeDays, claimLeaseMs, maxAttempts, sweepBatchCap } = config.notices.dispatch;
      const claimed = await this.claimBatch({ maxAgeDays, claimLeaseMs, maxAttempts, sweepBatchCap, ...policy });
      const tally = await this.dispatchAll(claimed, await this.listCoveredTopics(claimed));
      const summary: SweepSummary = {
        status: "ok",
        source: triggerSource,
        processed: claimed.length,
        sent: tally.sent,
        failed: tally.failed,
        skippedNoTopics: tally.skippedNoTopics,
        cfCalls: tally.cfCalls,
        dedupedDocs: tally.sent - tally.sentGroups,
        durationMs: this.clock.now().getTime() - startedAt,
      };
      if (summary.processed > 0) logger.info({ event: "notices.dispatch.sweep_completed", ...summary }, "Dispatch sweep complete");
      else logger.debug({ event: "notices.dispatch.sweep_empty", ...summary }, "Dispatch sweep complete (empty)");
      return summary;
    } finally {
      this.sweepInFlight = false;
    }
  }

  async dispatchGroup(members: NoticeDoc[], coveredTopics: readonly string[] = []): Promise<DispatchOutcome> {
    const union = this.unionTopics(members);
    if (union.length === 0) return this.skip(members, "no-topic");
    const plan = toPushPlan(union, coveredTopics);
    if (plan.topics.length === 0) return this.skip(members, "duplicate", coveredTopics);
    const representative = selectRepresentative(members, (m) => buildTopics(m, noticesConfig.categories).length > 0);
    if (members.length > 1) {
      logger.info(
        {
          event: "notices.dispatch.group_merged",
          memberCount: members.length,
          sourceIds: members.map((m) => m.sourceId),
          topicCount: union.length,
          articleNo: representative.articleNo,
          title: representative.title,
        },
        "Push group merged",
      );
    }
    return this.send(members, { representative, plan });
  }

  private async listCoveredTopics(claimed: NoticeDoc[]): Promise<Map<string, string[]>> {
    if (claimed.length === 0) return new Map();
    const clusterIds = [...new Map(claimed.map((notice) => [clusterKeyOf(notice), notice.dupOf ?? notice._id])).values()];
    const copies = await this.repository.listPushedCopies(clusterIds, claimed.map((notice) => notice._id));
    return toCoveredTopicsByCluster(copies, toCoverageStart(this.clock.now()), noticesConfig.categories);
  }

  private async claimBatch(policy: DispatchPolicy): Promise<NoticeDoc[]> {
    const claimed: NoticeDoc[] = [];
    while (claimed.length < policy.sweepBatchCap) {
      const now = this.clock.now();
      const notice = await this.repository.claimNextPending(toClaimWindow(now, policy), now);
      if (!notice) break;
      claimed.push(notice);
    }
    return claimed;
  }

  private async dispatchAll(claimed: NoticeDoc[], coveredByCluster: ReadonlyMap<string, string[]>): Promise<SweepTally> {
    const tally: SweepTally = { sent: 0, failed: 0, skippedNoTopics: 0, skippedDuplicate: 0, cfCalls: 0, sentGroups: 0 };
    for (const members of groupByClusterKey(claimed)) {
      const outcome = await this.dispatchGroup(members, members[0] ? (coveredByCluster.get(clusterKeyOf(members[0])) ?? []) : []);
      if (outcome.result === "skippedNoTopics") tally.skippedNoTopics += members.length;
      else if (outcome.result === "skippedDuplicate") tally.skippedDuplicate += members.length;
      else tally.cfCalls += 1;
      if (outcome.result === "sent") [tally.sent, tally.sentGroups] = [tally.sent + members.length, tally.sentGroups + 1];
      if (outcome.result === "failed") tally.failed += members.length;
    }
    return tally;
  }

  private unionTopics(members: NoticeDoc[]): string[] {
    const topics = Array.from(new Set(members.flatMap((m) => buildTopics(m, noticesConfig.categories))));
    if (topics.length <= MAX_TOPICS_PER_PUSH) return topics;
    logger.warn(
      {
        event: "notices.dispatch.topics_truncated",
        topicCount: topics.length,
        cap: MAX_TOPICS_PER_PUSH,
        memberCount: members.length,
        sourceIds: members.map((m) => m.sourceId),
      },
      "Push topic union exceeds cap — truncating",
    );
    return topics.slice(0, MAX_TOPICS_PER_PUSH);
  }

  private async skip(members: NoticeDoc[], reason: SkipReason, coveredTopics: readonly string[] = []): Promise<DispatchOutcome> {
    for (const member of members) await this.repository.recordSkipped(member._id, toSkippedFields(this.clock.now(), reason));
    const fields = { noticeId: String(members[0]?._id), sourceId: members[0]?.sourceId, memberCount: members.length };
    if (reason === "no-topic") {
      logger.info({ event: "notices.dispatch.skipped_no_topics", ...fields }, "Push skipped: no topics");
      return { result: "skippedNoTopics" };
    }
    logger.info({ event: "notices.dispatch.skipped_duplicate", ...fields, coveredTopics: coveredTopics.length, duplicatePush: DUPLICATE_PUSH }, "Push skipped: the cluster already reached these boards");
    return { result: "skippedDuplicate" };
  }

  private async send(members: NoticeDoc[], { representative, plan }: { representative: NoticeDoc; plan: PushPlan }): Promise<DispatchOutcome> {
    const noticeId = String(representative._id);
    const { topics, excludeTopics } = plan;
    try {
      const fnResponse = await this.client.sendPush(representative, topics, excludeTopics);
      for (const member of members) await this.repository.recordPushed(member._id, toPushedFields(this.clock.now()));
      logger.info(
        {
          event: "notices.dispatch.sent",
          noticeId,
          topics: topics.length,
          memberCount: members.length,
          sent: fnResponse.sent,
          failed: fnResponse.failed,
          cleanedUp: fnResponse.cleanedUp,
          sentTopics: topics,
          excludeTopics,
          excluded: fnResponse.excluded,
        },
        "Push sent",
      );
      if (excludeTopics.length > 0 && fnResponse.excluded === undefined && fnResponse.suppressed !== true) {
        logger.warn(
          { event: "notices.dispatch.exclusion_unconfirmed", noticeId, excludeTopics },
          "Push sent with excluded topics, but the function did not confirm excluding them",
        );
      }
      return { result: "sent", fnResponse };
    } catch (err: unknown) {
      for (const member of members) await this.repository.recordReleased(member._id, toReleasedFields(err));
      logger.warn(
        { event: "notices.dispatch.failed", noticeId, topics: topics.length, memberCount: members.length, err },
        "Push failed",
      );
      return { result: "failed", error: err };
    }
  }
}
