import { Module } from "@nestjs/common";
import { BusConfigModule } from "../../../bus/config/bus-config.module";
import { SubwayStationsModule } from "../../../subway/stations/subway-stations.module";
import { UiBusGroupModule } from "../../bus-group/ui-bus-group.module";
import { UiModule } from "../../ui.module";
import { UiTransitModule } from "../ui-transit.module";
import { UiTransitTabController } from "./ui-transit-tab.controller";
import { UiTransitTabService } from "./ui-transit-tab.service";

@Module({
  imports: [UiModule, UiTransitModule, UiBusGroupModule, BusConfigModule, SubwayStationsModule],
  controllers: [UiTransitTabController],
  providers: [UiTransitTabService],
})
export class UiTransitTabModule {}
