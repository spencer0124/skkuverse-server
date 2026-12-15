import { Injectable } from "@nestjs/common";
import { NoticesBlocksService } from "../blocks/notices-blocks.service";
import { NoticesCalendarService } from "../calendar/notices-calendar.service";
import { NoticesScheduleService } from "../schedule/notices-schedule.service";
import { toDetailItem, toReleasedSchedule } from "./notices-detail.mapper";
import type { NoticeCopyRef, NoticeDetailRow } from "./notices-detail.document";
import { NoticesDetailRepository } from "./notices-detail.repository";
import type { NoticeParts } from "./notices-detail.types";
import type { NoticeDetail } from "./notices-detail.wire";

@Injectable()
export class NoticesDetailService {
  constructor(
    private readonly repository: NoticesDetailRepository,
    private readonly schedules: NoticesScheduleService,
    private readonly blocks: NoticesBlocksService,
    private readonly calendar: NoticesCalendarService,
  ) {}

  async findNotice(sourceId: string, articleNo: number): Promise<NoticeDetail | null> {
    const parts = await this.findNoticeParts(sourceId, articleNo);
    return parts && toDetailItem(parts.doc, toReleasedSchedule(parts.schedule), parts.blocks);
  }

  async findNoticeParts(sourceId: string, articleNo: number): Promise<NoticeParts | null> {
    const doc = await this.repository.findNotice(sourceId, articleNo);
    return doc && this.describeNoticeParts(doc);
  }

  async findNoticePartsByShareCode(code: string): Promise<NoticeParts | null> {
    const doc = await this.repository.findNoticeByShareCode(code);
    return doc && this.describeNoticeParts(doc);
  }

  findNoticeRow(sourceId: string, articleNo: number): Promise<NoticeDetailRow | null> {
    return this.repository.findNotice(sourceId, articleNo);
  }

  async describeNoticeParts(doc: NoticeDetailRow): Promise<NoticeParts> {
    return { doc, schedule: await this.schedules.describeSchedule(doc), blocks: this.blocks.describeBlocks(doc) };
  }

  async listCopies(notice: Pick<NoticeDetailRow, "_id" | "dupOf">): Promise<NoticeCopyRef[]> {
    return notice.dupOf ? this.repository.listCopies(notice.dupOf, notice._id) : [];
  }

  async exportCalendar(sourceId: string, articleNo: number): Promise<string | null> {
    const doc = await this.repository.findNotice(sourceId, articleNo);
    if (!doc) return null;
    return this.calendar.exportCalendar(doc, await this.schedules.describeSchedule(doc));
  }
}
