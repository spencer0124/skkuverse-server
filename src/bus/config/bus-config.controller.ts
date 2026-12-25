import { Controller, Get, Param, UseInterceptors } from "@nestjs/common";
import { AppError } from "../../http/app.error";
import { CacheControl } from "../../http/cache-control.decorator";
import { EtagInterceptor, withEtag } from "../../http/etag.interceptor";
import { Lang } from "../../http/lang.decorator";
import type { WithEtag } from "../../http/response.types";
import type { SupportedLang } from "../../infra/types";
import { CONFIG_CACHE_CONTROL } from "./bus-config.constants";
import { BusConfigService } from "./bus-config.service";
import type { BusConfig, BusGroup } from "./bus-config.wire";

@Controller("bus/config")
export class BusConfigController {
  constructor(private readonly busConfig: BusConfigService) {}

  @Get()
  @UseInterceptors(EtagInterceptor)
  @CacheControl(CONFIG_CACHE_CONTROL)
  async getConfig(@Lang() lang: SupportedLang): Promise<WithEtag<BusConfig>> {
    const [groups, etag] = await Promise.all([this.busConfig.getBusGroups(lang), this.busConfig.computeEtag(lang)]);
    return withEtag({ groups }, etag);
  }

  @Get(":groupId")
  @UseInterceptors(EtagInterceptor)
  @CacheControl(CONFIG_CACHE_CONTROL)
  async getGroup(@Param("groupId") groupId: string, @Lang() lang: SupportedLang): Promise<WithEtag<BusGroup>> {
    const [etag, group] = await Promise.all([this.busConfig.computeGroupEtag(groupId, lang), this.busConfig.getGroupById(groupId, lang)]);
    if (!etag || !group) throw new AppError("GROUP_NOT_FOUND", `Unknown groupId: ${groupId}`, 404);
    return withEtag(group, etag);
  }
}
