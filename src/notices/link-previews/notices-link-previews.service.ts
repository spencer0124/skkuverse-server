import { Injectable } from "@nestjs/common";
import logger from "../../infra/logger";
import { MAX_PREVIEW_URLS } from "./notices-link-previews.constants";
import { toLinkPreviews } from "./notices-link-previews.mapper";
import { NoticesLinkPreviewsRepository } from "./notices-link-previews.repository";
import type { LinkPreview } from "./notices-link-previews.types";

@Injectable()
export class NoticesLinkPreviewsService {
  constructor(private readonly repository: NoticesLinkPreviewsRepository) {}

  // WHY: a preview only dresses a link up, as place names dress a schedule: a failed read costs the previews, never the detail.
  async describeLinkPreviews(urls: readonly string[]): Promise<ReadonlyMap<string, LinkPreview>> {
    const asked = [...new Set(urls)].slice(0, MAX_PREVIEW_URLS);
    if (asked.length === 0) return new Map();
    try {
      return toLinkPreviews(await this.repository.listLinkPreviews(asked));
    } catch (err) {
      logger.warn({ event: "notices.link_previews.unavailable", count: asked.length, err }, "Link previews left out: the read failed");
      return new Map();
    }
  }
}
