import { Module } from "@nestjs/common";
import { Clock } from "../../infra/clock";
import { BusShuttleFactsRepository } from "./bus-shuttle-facts.repository";
import { BusShuttleFactsService } from "./bus-shuttle-facts.service";

@Module({
  providers: [BusShuttleFactsService, BusShuttleFactsRepository, Clock],
  exports: [BusShuttleFactsService],
})
export class BusShuttleFactsModule {}
