import { Module } from "@nestjs/common";
import { Clock } from "../infra/clock";
import { CalendarRepository } from "./calendar.repository";
import { CalendarService } from "./calendar.service";

@Module({
  providers: [CalendarService, CalendarRepository, Clock],
  exports: [CalendarService],
})
export class CalendarModule {}
