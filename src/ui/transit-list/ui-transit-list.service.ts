import { Injectable } from "@nestjs/common";
import { Clock } from "../../infra/clock";
import { createLogThrottle } from "../../shared/log-throttle.util";
import logger from "../../infra/logger";
import type { SupportedLang } from "../../infra/types";
import { UiBusGroupService } from "../bus-group/ui-bus-group.service";
import { toBusGroupCard } from "./ui-transit-list.mapper";
import type { TransitList } from "./ui-transit-list.wire";

const HOUR_MS = 60 * 60_000;

@Injectable()
export class UiTransitListService {
  private readonly legacyCallThrottle = createLogThrottle(HOUR_MS, () => this.clock.now().getTime());

  constructor(
    private readonly busGroups: UiBusGroupService,
    private readonly clock: Clock,
  ) {}

  // WHY: builds that predate GET /ui/home/transit still call this; an hourly line counts them until it is deleted.
  // SEE: docs/explanation/ui-architecture.md ("Open questions")
  async listBusGroupCards(lang: SupportedLang): Promise<TransitList> {
    const ticket = this.legacyCallThrottle.take("transitlist");
    if (ticket) {
      logger.warn({ event: "ui.transit_list.legacy_called", suppressed: ticket.suppressed }, "deprecated: /ui/home/transitlist called, use /ui/home/transit");
    }
    return (await this.busGroups.listShownBusGroups(lang)).map(toBusGroupCard);
  }
}
