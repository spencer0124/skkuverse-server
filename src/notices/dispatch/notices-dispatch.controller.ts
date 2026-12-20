import { Body, Controller, HttpCode, Post } from "@nestjs/common";
import { InternalRoute } from "../../http/internal-scope.decorator";
import logger from "../../infra/logger";
import { NoticesDispatchService } from "./notices-dispatch.service";
import type { DispatchPing } from "./notices-dispatch.types";
import type { SweepSummary } from "./notices-dispatch.wire";

@Controller("internal/notices")
export class NoticesDispatchController {
  constructor(private readonly dispatch: NoticesDispatchService) {}

  @Post("dispatch-pending")
  @HttpCode(200)
  @InternalRoute("notices.dispatch")
  async dispatchPending(@Body() body: DispatchPing | undefined): Promise<SweepSummary> {
    const ping = body || {};
    const triggerSource = typeof ping.source === "string" && ping.source ? ping.source : "internal";
    logger.debug(
      { event: "notices.dispatch.ping_received", source: triggerSource, cycleId: ping.cycleId, crawledAt: ping.crawledAt },
      "Dispatch ping received",
    );
    return this.dispatch.sweepPending(triggerSource);
  }
}
