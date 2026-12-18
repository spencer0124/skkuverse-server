import { Module } from "@nestjs/common";
import { CalendarModule } from "../../calendar/calendar.module";
import { Clock } from "../../infra/clock";
import { BusShuttleFactsModule } from "../shuttle-facts/bus-shuttle-facts.module";
import { BusScheduleContentRepository } from "./bus-schedule-content.repository";
import { BusScheduleContentService } from "./bus-schedule-content.service";

@Module({
  imports: [CalendarModule, BusShuttleFactsModule],
  providers: [BusScheduleContentService, BusScheduleContentRepository, Clock],
  exports: [BusScheduleContentService],
})
export class BusScheduleContentModule {}
