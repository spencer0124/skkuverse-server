import { Module } from "@nestjs/common";
import { Clock } from "../../../infra/clock";
import { NoticesScheduleModule } from "../../schedule/notices-schedule.module";
import { NoticesV2Module } from "../notices-v2.module";
import { NoticesV2PlacesController } from "./notices-v2-places.controller";
import { NoticesV2PlacesRepository } from "./notices-v2-places.repository";
import { NoticesV2PlacesService } from "./notices-v2-places.service";

@Module({
  imports: [NoticesV2Module, NoticesScheduleModule],
  controllers: [NoticesV2PlacesController],
  providers: [NoticesV2PlacesService, NoticesV2PlacesRepository, Clock],
})
export class NoticesV2PlacesModule {}
