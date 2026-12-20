import { Injectable } from "@nestjs/common";
import { BusConfigService } from "../../bus/config/bus-config.service";
import type { BusGroup } from "../../bus/config/bus-config.wire";
import { BusScheduleEndedService } from "../../bus/schedule-ended/bus-schedule-ended.service";
import { BusScheduleNotPostedService } from "../../bus/schedule-not-posted/bus-schedule-not-posted.service";
import { Clock } from "../../infra/clock";
import type { SupportedLang } from "../../infra/types";
import { isBusGroupVisible, toBusGroupServiceIds, toNotPostedBusGroupIds, withoutEndedBusGroups } from "./ui-bus-group.rules";

@Injectable()
export class UiBusGroupService {
  constructor(
    private readonly busConfig: BusConfigService,
    private readonly ended: BusScheduleEndedService,
    private readonly notPosted: BusScheduleNotPostedService,
    private readonly clock: Clock,
  ) {}

  // SEE: docs/explanation/ui-architecture.md ("Invariants"): the groups both transit flows show, in the bus config's order.
  async listShownBusGroups(lang: SupportedLang): Promise<BusGroup[]> {
    const now = this.clock.now();
    const visibleGroups = (await this.busConfig.getBusGroups(lang)).filter((group) => isBusGroupVisible(group.visibility, now));
    return withoutEndedBusGroups(visibleGroups, await this.ended.listEndedServiceIds(toBusGroupServiceIds(visibleGroups)));
  }

  // WHY: of the groups a flow shows, those whose every service shows a term the school has not posted; the card stays, marked.
  async listNotPostedBusGroupIds(groups: readonly BusGroup[]): Promise<string[]> {
    return toNotPostedBusGroupIds(groups, await this.notPosted.listNotPostedServiceIds(toBusGroupServiceIds(groups)));
  }
}
