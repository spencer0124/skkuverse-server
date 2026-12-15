import { Injectable } from "@nestjs/common";
import { WEB_ORIGIN } from "../../../infra/origins";
import { NoticesCalendarService } from "../../calendar/notices-calendar.service";
import { NoticesDetailService } from "../../detail/notices-detail.service";
import type { NoticeParts } from "../../detail/notices-detail.types";
import { NoticesLinkPreviewsService } from "../../link-previews/notices-link-previews.service";
import { noticesConfig } from "../../notices.config";
import { toDetailV2, toPublicCard, toPublicFull } from "./notices-v2-detail.mapper";
import type { NoticeDetailV2, NoticePublicV2 } from "./notices-v2-detail.wire";

@Injectable()
export class NoticesV2DetailService {
  constructor(
    private readonly details: NoticesDetailService,
    private readonly linkPreviews: NoticesLinkPreviewsService,
    private readonly calendar: NoticesCalendarService,
  ) {}

  async findNotice(sourceId: string, articleNo: number): Promise<NoticeDetailV2 | null> {
    const parts = await this.details.findNoticeParts(sourceId, articleNo);
    return parts && this.describeNotice(parts);
  }

  async findNoticeByShareCode(code: string): Promise<NoticeDetailV2 | null> {
    const parts = await this.details.findNoticePartsByShareCode(code);
    return parts && this.describeNotice(parts);
  }

  async findPublicNotice(sourceId: string, articleNo: number): Promise<NoticePublicV2 | null> {
    const doc = await this.details.findNoticeRow(sourceId, articleNo);
    if (!doc) return null;
    if (doc.legacyShared !== true) return toPublicCard(doc);
    return toPublicFull(await this.describeNotice(await this.details.describeNoticeParts(doc)));
  }

  async exportCalendar(sourceId: string, articleNo: number): Promise<string | null> {
    const parts = await this.details.findNoticeParts(sourceId, articleNo);
    return parts ? this.calendar.exportCalendar(parts.doc, parts.schedule) : null;
  }

  private async describeNotice(parts: NoticeParts): Promise<NoticeDetailV2> {
    const [previews, copies] = await Promise.all([
      this.linkPreviews.describeLinkPreviews(parts.blocks.refs?.links.map((link) => link.url) ?? []),
      this.details.listCopies(parts.doc),
    ]);
    return toDetailV2(parts, { previews, copies, sourceById: noticesConfig.sourceById, webOrigin: WEB_ORIGIN });
  }
}
