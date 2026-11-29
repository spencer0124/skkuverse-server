import { Module } from "@nestjs/common";
import { Clock } from "../../infra/clock";
import { NoticesCalendarService } from "./notices-calendar.service";

@Module({
  providers: [NoticesCalendarService, Clock],
  exports: [NoticesCalendarService],
})
export class NoticesCalendarModule {}
