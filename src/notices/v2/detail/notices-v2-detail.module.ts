import { Module } from "@nestjs/common";
import { NoticesCalendarModule } from "../../calendar/notices-calendar.module";
import { NoticesDetailModule } from "../../detail/notices-detail.module";
import { NoticesLinkPreviewsModule } from "../../link-previews/notices-link-previews.module";
import { NoticesV2Module } from "../notices-v2.module";
import { NoticesV2DetailController } from "./notices-v2-detail.controller";
import { NoticesV2DetailService } from "./notices-v2-detail.service";

@Module({
  imports: [NoticesV2Module, NoticesCalendarModule, NoticesDetailModule, NoticesLinkPreviewsModule],
  controllers: [NoticesV2DetailController],
  providers: [NoticesV2DetailService],
})
export class NoticesV2DetailModule {}
