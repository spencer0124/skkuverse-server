import { Controller, Get, Query } from "@nestjs/common";
import { CacheControl } from "../../../http/cache-control.decorator";
import { ZodValidationPipe } from "../../../http/zod-validation.pipe";
import { NOTICE_PLACES_CACHE_CONTROL } from "./notices-v2-places.constants";
import { noticePlacesRequest, type NoticePlacesRequest } from "./notices-v2-places.schema";
import { NoticesV2PlacesService } from "./notices-v2-places.service";
import type { NoticePlacesDay } from "./notices-v2-places.wire";

@Controller("v2/notices")
export class NoticesV2PlacesController {
  constructor(private readonly places: NoticesV2PlacesService) {}

  @Get("places")
  @CacheControl(NOTICE_PLACES_CACHE_CONTROL)
  day(@Query(new ZodValidationPipe(noticePlacesRequest, "INVALID_PARAMS", { fieldCodes: { date: "INVALID_DATE" } })) { date }: NoticePlacesRequest): Promise<NoticePlacesDay> {
    return this.places.describeDay(date);
  }
}
