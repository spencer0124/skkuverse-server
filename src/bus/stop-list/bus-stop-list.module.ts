import { Module } from "@nestjs/common";
import { BusScheduleEndedModule } from "../schedule-ended/bus-schedule-ended.module";
import { BusStopIndexModule } from "../stop-index/bus-stop-index.module";
import { BusStopListController } from "./bus-stop-list.controller";
import { BusStopListService } from "./bus-stop-list.service";

@Module({
  imports: [BusStopIndexModule, BusScheduleEndedModule],
  controllers: [BusStopListController],
  providers: [BusStopListService],
})
export class BusStopListModule {}
