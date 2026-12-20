import { Injectable } from "@nestjs/common";
import logger from "../../infra/logger";
import { BusScheduleService } from "../schedule/bus-schedule.service";
import { BusStopsService } from "../stops/bus-stops.service";
import type { FixedEstimate, ShuttleEtaDoc } from "./bus-eta.document";
import { BusEtaRepository } from "./bus-eta.repository";
import { runsOfDay, toEtaSequences, toSequenceLength } from "./bus-eta.rules";
import type { EtaRun, EtaSequence, SequenceLength, UpsertResult } from "./bus-eta.types";

interface EstimatedSequences {
  revision: number;
  sequences: readonly EtaSequence[];
  sequenceLength: SequenceLength;
}

@Injectable()
export class BusEtaService {
  private estimated: EstimatedSequences | null = null;

  constructor(
    private readonly repository: BusEtaRepository,
    private readonly schedule: BusScheduleService,
    private readonly stops: BusStopsService,
  ) {}

  async sequences(): Promise<readonly EtaSequence[]> {
    return (await this.current()).sequences;
  }

  async listFitting(serviceIds: string[], dates: string[]): Promise<ShuttleEtaDoc[]> {
    const [{ sequenceLength }, docs] = await Promise.all([this.current(), this.repository.listEstimates(serviceIds, dates)]);
    return docs.filter((d) => d.offsetsSec.length === sequenceLength(d.serviceId, d.routeType));
  }

  async listFixedFitting(serviceIds: string[], dates: string[], now: Date): Promise<FixedEstimate[]> {
    const [{ sequenceLength }, fixed] = await Promise.all([this.current(), this.repository.listFixedEstimates(serviceIds, dates, now)]);
    return fixed.filter((d) => d.offsetsSec.length === sequenceLength(d.serviceId, d.routeType));
  }

  async upsertFitting(docs: ShuttleEtaDoc[]): Promise<UpsertResult> {
    const { revision, sequenceLength } = await this.current();
    const fitting = docs.filter((d) => d.offsetsSec.length === sequenceLength(d.serviceId, d.routeType));
    const droppedCount = docs.length - fitting.length;
    if (droppedCount > 0) logger.info({ event: "bus.eta.estimates_dropped", revision, droppedCount }, "Estimates fetched for an older stop count left out of the write");
    return this.repository.upsertEstimates(fitting, sequenceLength);
  }

  async runsOn(sequence: EtaSequence, date: string): Promise<EtaRun[]> {
    const week = await this.schedule.resolveWeek(sequence.serviceId, date);
    const day = week?.days.find((d) => d.date === date);
    if (!day || (await this.schedule.isSuspendedOn(sequence.serviceId, date))) return [];
    return runsOfDay(day, { serviceId: sequence.serviceId, routeType: sequence.routeType, sequenceLength: sequence.stops.length });
  }

  async upcomingRuns(sequence: EtaSequence, now: Date): Promise<EtaRun[]> {
    const smart = await this.schedule.resolveSmartSchedule(sequence.serviceId);
    if (!smart || smart.status !== "active") return [];
    const ref = { serviceId: sequence.serviceId, routeType: sequence.routeType, sequenceLength: sequence.stops.length };
    return smart.days.flatMap((day) => runsOfDay(day, ref)).filter((run) => run.departAt.getTime() > now.getTime());
  }

  private async current(): Promise<EstimatedSequences> {
    const snapshot = await this.stops.current();
    if (snapshot.revision === this.estimated?.revision) return this.estimated;
    const sequences = toEtaSequences(snapshot.catalog, this.stops.etaOptIns());
    this.estimated = { revision: snapshot.revision, sequences, sequenceLength: toSequenceLength(sequences) };
    return this.estimated;
  }
}
