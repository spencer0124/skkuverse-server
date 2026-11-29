import { Module } from "@nestjs/common";
import { NoticesBlocksModule } from "../blocks/notices-blocks.module";
import { NoticesCalendarModule } from "../calendar/notices-calendar.module";
import { NoticesModule } from "../notices.module";
import { NoticesScheduleModule } from "../schedule/notices-schedule.module";
import { NoticesDetailController } from "./notices-detail.controller";
import { NoticesDetailRepository } from "./notices-detail.repository";
import { NoticesDetailService } from "./notices-detail.service";

@Module({
  imports: [NoticesModule, NoticesBlocksModule, NoticesCalendarModule, NoticesScheduleModule],
  controllers: [NoticesDetailController],
  providers: [NoticesDetailService, NoticesDetailRepository],
  exports: [NoticesDetailService],
})
export class NoticesDetailModule {}
