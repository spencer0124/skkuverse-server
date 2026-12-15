import { Injectable } from "@nestjs/common";
import { WEB_ORIGIN } from "../../../infra/origins";
import { NoticesCalendarService } from "../../calendar/notices-calendar.service";
import { NoticesDetailService } from "../../detail/notices-detail.service";
import { NoticesLinkPreviewsService } from "../../link-previews/notices-link-previews.service";
import { noticesConfig } from "../../notices.config";
import { toDetailV2 } from "./notices-v2-detail.mapper";
import type { NoticeDetailV2 } from "./notices-v2-detail.wire";

@Injectable()
export class NoticesV2DetailService {
  constructor(
    private readonly details: NoticesDetailService,
    private readonly linkPreviews: NoticesLinkPreviewsService,
    private readonly calendar: NoticesCalendarService,
  ) {}

  async findNotice(sourceId: string, articleNo: number): Promise<NoticeDetailV2 | null> {
    const parts = await this.details.findNoticeParts(sourceId, articleNo);
    if (!parts) return null;
    const [previews, copies] = await Promise.all([
      this.linkPreviews.describeLinkPreviews(parts.blocks.refs?.links.map((link) => link.url) ?? []),
      this.details.listCopies(parts.doc),
    ]);
    return toDetailV2(parts, { previews, copies, sourceById: noticesConfig.sourceById, webOrigin: WEB_ORIGIN });
  }

  async exportCalendar(sourceId: string, articleNo: number): Promise<string | null> {
    const parts = await this.details.findNoticeParts(sourceId, articleNo);
    return parts ? this.calendar.exportCalendar(parts.doc, parts.schedule) : null;
  }
}
