export type EtaKind = "baseline" | "live";

export type EtaTravel =
  | { model: "car" }
  | { model: "busLane"; corridorCarSec: number; corridorSec: number; spanCount: number; coverage: number };

export interface ShuttleEtaDoc {
  _id: string;
  kind: EtaKind;
  serviceId: string;
  routeType: string;
  date: string;
  time: string;
  departAt: Date;
  offsetsSec: number[];
  source: "naver" | "tmap";
  fetchedAt: Date;
  frozen?: true;
  frozenAt?: Date;
  travel?: EtaTravel;
  derivedFrom?: string;
  expiresAt: Date;
}

export type FixedEstimate = Pick<ShuttleEtaDoc, "_id" | "serviceId" | "routeType" | "date" | "time" | "offsetsSec">;
