import { Injectable } from "@nestjs/common";
import type { Collection } from "mongodb";
import config from "../../infra/config";
import { HOT_READ_MAX_TIME_MS } from "../../infra/db";
import logger from "../../infra/logger";
import { mongoCollection } from "../../infra/mongo";
import { isRecord } from "../../shared/object.util";
import { parseEach } from "../../shared/zod-list.util";
import { MAX_LOGGED_INVALID_PREVIEWS } from "./notices-link-previews.constants";
import type { LinkPreviewDoc } from "./notices-link-previews.document";
import { LINK_PREVIEW_PROJECTION, toLinkPreviewFilter } from "./notices-link-previews.query";
import { storedLinkPreview } from "./notices-link-previews.schema";

@Injectable()
export class NoticesLinkPreviewsRepository {
  // QUIRK(skkuverse-crawler): the key is the link URL as a notice stores it, so the read is an exact match on `_id`.
  async listLinkPreviews(urls: readonly string[]): Promise<LinkPreviewDoc[]> {
    const { valid, invalid } = parseEach(
      await this.linkPreviews().find(toLinkPreviewFilter(urls), { projection: LINK_PREVIEW_PROJECTION, maxTimeMS: HOT_READ_MAX_TIME_MS }).toArray(),
      storedLinkPreview,
      (doc, index) => (isRecord(doc) && typeof doc._id === "string" ? doc._id : `#${index}`),
    );
    if (invalid.length > 0) {
      logger.warn({ event: "notices.link_previews.invalid", count: invalid.length, invalid: invalid.slice(0, MAX_LOGGED_INVALID_PREVIEWS) }, "Link previews left out: they do not match the document schema");
    }
    return valid;
  }

  private linkPreviews(): Collection<LinkPreviewDoc> {
    return mongoCollection<LinkPreviewDoc>(config.notices.dbName, config.notices.collections.linkPreviews);
  }
}
