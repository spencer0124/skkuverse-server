import { Injectable } from "@nestjs/common";
import { BusConfigService } from "../../bus/config/bus-config.service";
import type { BusGroup } from "../../bus/config/bus-config.wire";
import { BusScheduleEndedService } from "../../bus/schedule-ended/bus-schedule-ended.service";
import { Clock } from "../../infra/clock";
import type { SupportedLang } from "../../infra/types";
import { isBusGroupVisible, toBusGroupServiceIds, withoutEndedBusGroups } from "./ui-bus-group.rules";

@Injectable()
export class UiBusGroupService {
  constructor(
    private readonly busConfig: BusConfigService,
    private readonly ended: BusScheduleEndedService,
    private readonly clock: Clock,
  ) {}

  // SEE: docs/explanation/ui-architecture.md ("Invariants"): the groups both transit flows show, in the bus config's order.
  async listShownBusGroups(lang: SupportedLang): Promise<BusGroup[]> {
    const now = this.clock.now();
    const visibleGroups = (await this.busConfig.getBusGroups(lang)).filter((group) => isBusGroupVisible(group.visibility, now));
    return withoutEndedBusGroups(visibleGroups, await this.ended.listEndedServiceIds(toBusGroupServiceIds(visibleGroups)));
  }
}
