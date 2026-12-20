import { Injectable } from "@nestjs/common";
import { Clock } from "../../../infra/clock";
import { createDatasetLoader, type DatasetLoader } from "../../../infra/dataset-loader";
import logger from "../../../infra/logger";
import { BusEtaService } from "../bus-eta.service";
import type { EtaRun, EtaSequence } from "../bus-eta.types";
import { BUS_LANE_CORRIDOR_LOG_INTERVAL_MS, LANE_HOURS, LANE_STRATEGIES } from "./bus-eta-lane.constants";
import { BusEtaLaneUnavailableError } from "../bus-eta.error";
import { BusEtaLaneReadError } from "./bus-eta-lane.error";
import { toCorridorSnapshot } from "./bus-eta-lane.mapper";
import { BusEtaLaneRepository } from "./bus-eta-lane.repository";
import { assertLaneStrategies, strategyOfRun } from "./bus-eta-lane.rules";
import type { LaneCorridorSnapshot, SequenceKey, SequenceStrategy } from "./bus-eta-lane.types";

@Injectable()
export class BusEtaLaneService {
  private readonly corridorLoader: DatasetLoader<LaneCorridorSnapshot>;
  private checked: { sequences: readonly EtaSequence[]; error: Error | null } | null = null;

  constructor(
    private readonly eta: BusEtaService,
    repository: BusEtaLaneRepository,
    clock: Clock,
  ) {
    this.corridorLoader = createDatasetLoader({
      name: "bus.lane_corridor",
      load: async () => {
        const stored = await repository.findCorridor();
        return stored && toCorridorSnapshot(stored);
      },
      clock,
      isReadError: (err): err is BusEtaLaneReadError => err instanceof BusEtaLaneReadError,
      toUnavailable: () => new BusEtaLaneUnavailableError(),
      readFailedEvent: "bus.lane_corridor.read_failed",
      logIntervalMs: BUS_LANE_CORRIDOR_LOG_INTERVAL_MS,
    });
  }

  async sequences(): Promise<readonly EtaSequence[]> {
    const sequences = await this.eta.sequences();
    if (this.checked?.sequences !== sequences) this.checked = { sequences, error: this.strategyError(sequences) };
    if (this.checked.error) throw this.checked.error;
    return sequences;
  }

  strategyOfRun(run: SequenceKey & Pick<EtaRun, "time">): SequenceStrategy {
    return strategyOfRun({ strategies: LANE_STRATEGIES, laneHours: LANE_HOURS }, run);
  }

  async corridor(): Promise<LaneCorridorSnapshot | null> {
    try {
      return await this.corridorLoader.get();
    } catch (err) {
      if (err instanceof BusEtaLaneUnavailableError) return null;
      throw err;
    }
  }

  private strategyError(sequences: readonly EtaSequence[]): Error | null {
    try {
      assertLaneStrategies(LANE_STRATEGIES, sequences);
      return null;
    } catch (err: unknown) {
      logger.error({ event: "bus.eta.lane_strategy_unmatched", err }, "The lane strategies name a sequence this bus-stops revision does not estimate");
      return err instanceof Error ? err : new Error(String(err));
    }
  }
}
