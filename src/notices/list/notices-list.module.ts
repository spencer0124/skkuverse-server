import { Module } from "@nestjs/common";
import { Clock } from "../../infra/clock";
import { NoticesModule } from "../notices.module";
import { NoticesListRepository } from "./notices-list.repository";
import { NoticesListService } from "./notices-list.service";

@Module({
  imports: [NoticesModule],
  providers: [NoticesListService, NoticesListRepository, Clock],
  exports: [NoticesListService],
})
export class NoticesListModule {}
