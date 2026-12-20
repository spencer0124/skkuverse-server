import { MiddlewareConsumer, Module, type NestModule } from "@nestjs/common";
import { NoticesRateLimitMiddleware } from "../../http/notices-rate-limit.middleware";
import { RequestAuthenticationMiddleware } from "../../http/request-authentication.middleware";

@Module({})
export class NoticesV2Module implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(RequestAuthenticationMiddleware).forRoutes("v2/notices");
    consumer.apply(NoticesRateLimitMiddleware).forRoutes("v2/notices");
  }
}
