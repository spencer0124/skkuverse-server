import { Module } from "@nestjs/common";
import { NoticesBlocksModule } from "../blocks/notices-blocks.module";
import { NoticesModule } from "../notices.module";
import { NoticesScheduleModule } from "../schedule/notices-schedule.module";
import { NoticesDetailRepository } from "./notices-detail.repository";
import { NoticesDetailService } from "./notices-detail.service";

@Module({
  imports: [NoticesModule, NoticesBlocksModule, NoticesScheduleModule],
  providers: [NoticesDetailService, NoticesDetailRepository],
  exports: [NoticesDetailService],
})
export class NoticesDetailModule {}
