import { MiddlewareConsumer, Module, type NestModule } from "@nestjs/common";
import { NoticesRateLimitMiddleware } from "../http/notices-rate-limit.middleware";
import { RequestAuthenticationMiddleware } from "../http/request-authentication.middleware";

@Module({})
export class NoticesModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(RequestAuthenticationMiddleware).forRoutes("notices");
    consumer.apply(NoticesRateLimitMiddleware).forRoutes("notices");
  }
}
