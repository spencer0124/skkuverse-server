import { Controller, Get, Res } from "@nestjs/common";
import type { Response } from "express";
import config from "../infra/config";
import { ping as pingDb } from "../infra/db";
import { createLogThrottle } from "../shared/log-throttle.util";
import logger from "../infra/logger";
import { PollerRegistryService } from "../scheduling/poller-registry.service";

const DB_DOWN_LOG_INTERVAL_MS = 60_000;

@Controller("health")
export class HealthController {
  private readonly dbDownThrottle = createLogThrottle(DB_DOWN_LOG_INTERVAL_MS);

  constructor(private readonly pollers: PollerRegistryService) {}

  @Get()
  health(@Res() res: Response): void {
    res.status(200).json({ status: "ok", uptime: process.uptime() });
  }

  @Get("ready")
  async ready(@Res() res: Response): Promise<void> {
    try {
      await pingDb();
      const pollersReady = config.runsPollers() ? this.pollers.isReady() : true;
      if (!pollersReady) {
        res.status(503).json({ status: "unavailable", reason: "pollers not started" });
        return;
      }
      res.status(200).json({ status: "ready", uptime: process.uptime() });
    } catch (err) {
      const ticket = this.dbDownThrottle.take("db");
      if (ticket) {
        logger.error(
          { event: "health.db_unreachable", err, suppressed: ticket.suppressed },
          "Readiness check: database unreachable",
        );
      }
      res.status(503).json({ status: "unavailable", reason: "db unreachable" });
    }
  }
}
