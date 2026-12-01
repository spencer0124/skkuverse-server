import { Injectable } from "@nestjs/common";
import { Clock } from "../../infra/clock";
import config from "../../infra/config";
import logger from "../../infra/logger";
import type { NoticeDoc } from "../notices.document";
import { clusterKeyOf } from "../notices.rules";
import { buildTopics, TOPIC_CAP } from "../notices.topics";
import { NoticesDispatchClient } from "./notices-dispatch.client";
import { NoticesDispatchRepository } from "./notices-dispatch.repository";
import { DUPLICATE_PUSH } from "./notices-dispatch.constants";
import {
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

/** SEE: docs/decisions/0003-fcm-dispatch-cloud-function-claim-lease.md and 0005 (one push per cross-posted article). */
@Injectable()
export class NoticesDispatchService {
  // WHY: one sweep at a time per process; across replicas the atomic claim keeps a notice to one push.
  private sweepInFlight = false;

  constructor(
    private readonly repository: NoticesDispatchRepository,
    private readonly client: NoticesDispatchClient,
    private readonly clock: Clock,
  ) {}

  // WHY: `policy` overrides config only from specs; the crawler's ping and the safety-net poller pass none.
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

  /**
   * SEE: docs/decisions/0005-notice-dispatch-content-group.md — one Cloud Function call for a group of copies, to the
   * boards the cluster's pushes of the last REPOST_PUSH_AFTER_DAYS days (`coveredTopics`) did not reach.
   */
  async dispatchGroup(members: NoticeDoc[], coveredTopics: readonly string[] = []): Promise<DispatchOutcome> {
    const union = this.unionTopics(members);
    if (union.length === 0) return this.skip(members, "no-topic");
    const plan = toPushPlan(union, coveredTopics);
    if (plan.topics.length === 0) return this.skip(members, "duplicate", coveredTopics);
    const representative = selectRepresentative(members, (m) => buildTopics(m).length > 0);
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

  // WHY: one read per sweep for every claimed cluster, after the claim and before any send, so a copy that pushed in an
  // earlier sweep is seen however far apart the sweeps were. A failed read rejects the sweep: the claims expire with
  // their lease and no copy pushes in full by mistake.
  private async listCoveredTopics(claimed: NoticeDoc[]): Promise<Map<string, string[]>> {
    if (claimed.length === 0) return new Map();
    const clusterIds = [...new Map(claimed.map((notice) => [clusterKeyOf(notice), notice.dupOf ?? notice._id])).values()];
    const copies = await this.repository.listPushedCopies(clusterIds, toCoverageStart(this.clock.now()), claimed.map((notice) => notice._id));
    return toCoveredTopicsByCluster(copies);
  }

  // WHY: claim the whole batch before sending any of it: cross-posted copies are crawled 5-15 s apart, so one sweep
  // normally holds the whole family and can merge it. sweepBatchCap counts documents, not groups.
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

  // WHY: a device on two boards of the group is returned once by the CF's array-contains-any query, so the union
  // cannot bring the duplicate back; over TOPIC_CAP the CF refuses the payload, so the tail is cut loudly.
  private unionTopics(members: NoticeDoc[]): string[] {
    const topics = Array.from(new Set(members.flatMap((m) => buildTopics(m))));
    if (topics.length <= TOPIC_CAP) return topics;
    logger.warn(
      {
        event: "notices.dispatch.topics_truncated",
        topicCount: topics.length,
        cap: TOPIC_CAP,
        memberCount: members.length,
        sourceIds: members.map((m) => m.sourceId),
      },
      "Push topic union exceeds cap — truncating",
    );
    return topics.slice(0, TOPIC_CAP);
  }

  // WHY: a skip is resolved, told apart from a push, so the sweep stops claiming it (umbrella issue 75) and `pushedAt` still
  // means a push happened. "no-topic": nothing subscribable. "duplicate": the cluster's earlier push reached every board.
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

  // WHY: any failure, a write after the send included, releases every member's lease for the next sweep; a failed
  // release itself rejects, and the sweep's `finally` still frees the next one.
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
