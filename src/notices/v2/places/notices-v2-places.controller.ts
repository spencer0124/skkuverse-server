import { Controller, Get, Query } from "@nestjs/common";
import { AccessRoute } from "../../../http/access-route.decorator";
import { CacheControl } from "../../../http/cache-control.decorator";
import { ZodValidationPipe } from "../../../http/zod-validation.pipe";
import { NOTICE_PLACES_CACHE_CONTROL } from "./notices-v2-places.constants";
import { noticePlacesRequest, type NoticePlacesRequest } from "./notices-v2-places.schema";
import { NoticesV2PlacesService } from "./notices-v2-places.service";
import type { NoticePlacesWindow } from "./notices-v2-places.wire";

@Controller("v2/notices")
export class NoticesV2PlacesController {
  constructor(private readonly places: NoticesV2PlacesService) {}

  @Get("places")
  @AccessRoute("notices-item")
  @CacheControl(NOTICE_PLACES_CACHE_CONTROL)
  window(@Query(new ZodValidationPipe(noticePlacesRequest, "INVALID_PARAMS", { fieldCodes: { from: "INVALID_DATE", to: "INVALID_DATE" } })) { from, to }: NoticePlacesRequest): Promise<NoticePlacesWindow> {
    return this.places.describeWindow(from !== undefined && to !== undefined ? { from, to } : null);
  }
}
