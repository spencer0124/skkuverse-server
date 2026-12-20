import { Injectable, type OnModuleInit } from "@nestjs/common";
import { Clock } from "../../../infra/clock";
import config from "../../../infra/config";
import logger from "../../../infra/logger";
import { PollerRegistryService } from "../../../scheduling/poller-registry.service";
import { DailyCap } from "../../../shared/daily-cap.util";
import { BusEtaService } from "../bus-eta.service";
import { BusEtaForecastService } from "../forecast/bus-eta-forecast.service";
import { BusEtaBaselineService } from "./bus-eta-baseline.service";

const POLL_INTERVAL_MS = 5 * 60_000;

@Injectable()
export class BusEtaBaselinePoller implements OnModuleInit {
  constructor(
    private readonly registry: PollerRegistryService,
    private readonly eta: BusEtaService,
    private readonly forecast: BusEtaForecastService,
    private readonly clock: Clock,
  ) {}

  onModuleInit(): void {
    if (!config.shuttleEta.enabled) return logger.info({ event: "bus.eta.disabled", poller: "shuttle-eta-baseline" }, "SHUTTLE_ETA=off: poller not registered");
    const baseline = new BusEtaBaselineService({
      sequences: () => this.forecast.sequences(),
      upcomingRuns: (sequence, now) => this.eta.upcomingRuns(sequence, now),
      forecast: this.forecast,
      readEtas: (serviceIds, dates) => this.eta.listFitting(serviceIds, dates),
      writeEtas: (docs) => this.eta.upsertFitting(docs),
      cap: new DailyCap("tmap", config.shuttleEta.tmapDailyCap),
      sleep: (ms) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
    });
    this.registry.registerPoller(() => baseline.tick(this.clock.now()), POLL_INTERVAL_MS, "shuttle-eta-baseline");
  }
}
