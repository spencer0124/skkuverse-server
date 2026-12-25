import { Controller, Get } from "@nestjs/common";
import { CacheControl } from "../http/cache-control.decorator";
import { APP_CONFIG_CACHE_CONTROL } from "./app-config.constants";
import { AppConfigService } from "./app-config.service";
import type { AppClientConfig } from "./app-config.wire";

@Controller("app")
export class AppConfigController {
  constructor(private readonly appConfig: AppConfigService) {}

  @Get("config")
  @CacheControl(APP_CONFIG_CACHE_CONTROL)
  getConfig(): Promise<AppClientConfig> {
    return this.appConfig.getConfig();
  }
}
