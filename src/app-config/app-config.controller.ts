import { Controller, Get } from "@nestjs/common";
import { CacheControl } from "../http/cache-control.decorator";
import { AppConfigService } from "./app-config.service";
import type { AppClientConfig } from "./app-config.wire";

const APP_CONFIG_CACHE_CONTROL = "public, max-age=60";

@Controller("app")
export class AppConfigController {
  constructor(private readonly appConfig: AppConfigService) {}

  @Get("config")
  @CacheControl(APP_CONFIG_CACHE_CONTROL)
  getConfig(): Promise<AppClientConfig> {
    return this.appConfig.getConfig();
  }
}
