import { Injectable } from "@nestjs/common";
import { NoticesDetailService } from "../../detail/notices-detail.service";
import { NoticesLinkPreviewsService } from "../../link-previews/notices-link-previews.service";
import { toDetailV2 } from "./notices-v2-detail.mapper";
import type { NoticeDetailV2 } from "./notices-v2-detail.wire";

@Injectable()
export class NoticesV2DetailService {
  constructor(
    private readonly details: NoticesDetailService,
    private readonly linkPreviews: NoticesLinkPreviewsService,
  ) {}

  async findNotice(sourceId: string, articleNo: number): Promise<NoticeDetailV2 | null> {
    const parts = await this.details.findNoticeParts(sourceId, articleNo);
    if (!parts) return null;
    return toDetailV2(parts, await this.linkPreviews.describeLinkPreviews(parts.blocks.refs?.links.map((link) => link.url) ?? []));
  }
}
