import { Injectable, type OnModuleInit } from "@nestjs/common";
import { ObjectId, type Collection } from "mongodb";
import { createCachedLoader } from "../../../infra/cached-loader";
import config from "../../../infra/config";
import { HOT_READ_MAX_TIME_MS } from "../../../infra/db";
import logger from "../../../infra/logger";
import { ensureIndexesAtBoot, mongoCollection } from "../../../infra/mongo";
import { createLogThrottle } from "../../../shared/log-throttle.util";
import { isRecord } from "../../../shared/object.util";
import { parseEach } from "../../../shared/zod-list.util";
import type { NoticeDoc } from "../../notices.document";
import { INVALID_NOTICES_LOG_INTERVAL_MS, MAX_LOGGED_INVALID_NOTICES, PLACED_NOTICES_STALE_WINDOW_MS, PLACED_NOTICES_TTL_MS } from "./notices-v2-places.constants";
import type { PlacedNoticeRow } from "./notices-v2-places.document";
import { PLACE_ID_INDEXES, PLACED_NOTICE_PROJECTION, toPlacedNoticeFilter } from "./notices-v2-places.query";
import { placedNoticeRow } from "./notices-v2-places.schema";

@Injectable()
export class NoticesV2PlacesRepository implements OnModuleInit {
  private readonly invalidThrottle = createLogThrottle(INVALID_NOTICES_LOG_INTERVAL_MS);

  // SEE: docs/reference/notices-api.md ("GET /v2/notices/places"): one read of every placed notice serves every date.
  private readonly placedNotices = createCachedLoader({
    name: "notices.placed_notices",
    ttlMs: PLACED_NOTICES_TTL_MS,
    staleWindowMs: PLACED_NOTICES_STALE_WINDOW_MS,
    load: () => this.readPlacedNotices(),
  });

  onModuleInit(): Promise<void> {
    return ensureIndexesAtBoot("notices.places", () => this.ensureIndexes());
  }

  listPlacedNotices(): Promise<readonly PlacedNoticeRow[]> {
    return this.placedNotices.get();
  }

  private async readPlacedNotices(): Promise<PlacedNoticeRow[]> {
    const { valid, invalid } = parseEach(
      await this.notices().find(toPlacedNoticeFilter(config.notices.serviceStartDate), { projection: PLACED_NOTICE_PROJECTION, maxTimeMS: HOT_READ_MAX_TIME_MS }).toArray(),
      placedNoticeRow,
      (doc, index) => (isRecord(doc) && doc._id instanceof ObjectId ? doc._id.toHexString() : `#${index}`),
    );
    const ticket = invalid.length > 0 ? this.invalidThrottle.take(invalid.join("|")) : null;
    if (ticket) {
      logger.warn({ event: "notices.places.invalid", count: invalid.length, invalid: invalid.slice(0, MAX_LOGGED_INVALID_NOTICES), ...ticket }, "Notices left out of the day map: they do not match the document schema");
    }
    return valid;
  }

  private async ensureIndexes(): Promise<void> {
    await Promise.all(PLACE_ID_INDEXES.map(({ key, options }) => this.notices().createIndex(key, options)));
  }

  private notices(): Collection<NoticeDoc> {
    return mongoCollection<NoticeDoc>(config.notices.dbName, config.notices.collections.notices);
  }
}
