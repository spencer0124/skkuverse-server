import { Module } from "@nestjs/common";
import { BusScheduleModule } from "../schedule/bus-schedule.module";
import { BusScheduleEndedService } from "./bus-schedule-ended.service";

@Module({
  imports: [BusScheduleModule],
  providers: [BusScheduleEndedService],
  exports: [BusScheduleEndedService],
})
export class BusScheduleEndedModule {}
