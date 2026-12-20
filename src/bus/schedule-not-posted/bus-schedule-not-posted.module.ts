import { Module } from "@nestjs/common";
import { BusScheduleModule } from "../schedule/bus-schedule.module";
import { BusScheduleNotPostedService } from "./bus-schedule-not-posted.service";

@Module({
  imports: [BusScheduleModule],
  providers: [BusScheduleNotPostedService],
  exports: [BusScheduleNotPostedService],
})
export class BusScheduleNotPostedModule {}
