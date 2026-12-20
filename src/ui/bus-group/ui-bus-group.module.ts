import { Module } from "@nestjs/common";
import { BusConfigModule } from "../../bus/config/bus-config.module";
import { BusScheduleEndedModule } from "../../bus/schedule-ended/bus-schedule-ended.module";
import { BusScheduleNotPostedModule } from "../../bus/schedule-not-posted/bus-schedule-not-posted.module";
import { Clock } from "../../infra/clock";
import { UiBusGroupService } from "./ui-bus-group.service";

@Module({
  imports: [BusConfigModule, BusScheduleEndedModule, BusScheduleNotPostedModule],
  providers: [UiBusGroupService, Clock],
  exports: [UiBusGroupService],
})
export class UiBusGroupModule {}
