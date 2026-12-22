import { MiddlewareConsumer, Module, type NestModule } from "@nestjs/common";
import { GeneralRateLimitMiddleware } from "../http/general-rate-limit.middleware";
import { Clock } from "../infra/clock";
import { TaxiPoolController } from "./taxi-pool.controller";
import { TaxiPoolRepository } from "./taxi-pool.repository";
import { TaxiPoolService } from "./taxi-pool.service";

@Module({
  controllers: [TaxiPoolController],
  providers: [TaxiPoolService, TaxiPoolRepository, Clock],
})
export class TaxiPoolModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(GeneralRateLimitMiddleware).forRoutes("taxi-pool");
  }
}
