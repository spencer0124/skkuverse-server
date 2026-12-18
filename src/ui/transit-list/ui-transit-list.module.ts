import { Module } from "@nestjs/common";
import { Clock } from "../../infra/clock";
import { UiBusGroupModule } from "../bus-group/ui-bus-group.module";
import { UiModule } from "../ui.module";
import { UiTransitListController } from "./ui-transit-list.controller";
import { UiTransitListService } from "./ui-transit-list.service";

@Module({
  imports: [UiModule, UiBusGroupModule],
  controllers: [UiTransitListController],
  providers: [UiTransitListService, Clock],
})
export class UiTransitListModule {}
