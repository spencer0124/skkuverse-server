import { Controller, Get, StreamableFile } from "@nestjs/common";
import { AccessRoute } from "../../../http/access-route.decorator";
import { AppError } from "../../../http/app.error";
import { RouteInput } from "../../../http/route-input.decorator";
import { ZodValidationPipe } from "../../../http/zod-validation.pipe";
import { noticeDetailRequestV2, noticeShareRequestV2, type NoticeDetailRequestV2, type NoticeShareRequestV2 } from "./notices-v2-detail.schema";
import { NoticesV2DetailService } from "./notices-v2-detail.service";
import type { NoticeDetailV2, NoticePublicV2 } from "./notices-v2-detail.wire";

const noticeRequestPipe = new ZodValidationPipe(noticeDetailRequestV2, "INVALID_PARAMS", { fieldCodes: { sourceId: "INVALID_SOURCE_ID" } });
const shareRequestPipe = new ZodValidationPipe(noticeShareRequestV2, "INVALID_PARAMS");
const CALENDAR_CONTENT_TYPE = "text/calendar; charset=utf-8";

@Controller("v2/notices")
export class NoticesV2DetailController {
  constructor(private readonly notices: NoticesV2DetailService) {}

  @Get("share/:code")
  async detailByShareCode(@RouteInput(shareRequestPipe) { code }: NoticeShareRequestV2): Promise<NoticeDetailV2> {
    const notice = await this.notices.findNoticeByShareCode(code);
    if (!notice) throw new AppError("NOT_FOUND", "notice not found", 404);
    return notice;
  }

  @Get(":sourceId/:articleNo")
  @AccessRoute("notices-item")
  async detail(@RouteInput(noticeRequestPipe) { sourceId, articleNo }: NoticeDetailRequestV2): Promise<NoticeDetailV2> {
    const notice = await this.notices.findNotice(sourceId, articleNo);
    if (!notice) throw new AppError("NOT_FOUND", "notice not found", 404);
    return notice;
  }

  @Get(":sourceId/:articleNo/public")
  async publicDetail(@RouteInput(noticeRequestPipe) { sourceId, articleNo }: NoticeDetailRequestV2): Promise<NoticePublicV2> {
    const notice = await this.notices.findPublicNotice(sourceId, articleNo);
    if (!notice) throw new AppError("NOT_FOUND", "notice not found", 404);
    return notice;
  }

  // SEE: docs/reference/notices-api.md ("GET /v2/notices/:sourceId/:articleNo/schedule.ics"): a file, outside the JSON envelope.
  @Get(":sourceId/:articleNo/schedule.ics")
  @AccessRoute("notices-item")
  async calendar(@RouteInput(noticeRequestPipe) { sourceId, articleNo }: NoticeDetailRequestV2): Promise<StreamableFile> {
    const calendar = await this.notices.exportCalendar(sourceId, articleNo);
    if (!calendar) throw new AppError("NOT_FOUND", "notice has no calendar events", 404);
    return new StreamableFile(Buffer.from(calendar, "utf8"), { type: CALENDAR_CONTENT_TYPE });
  }
}
