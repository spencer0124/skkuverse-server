import type { Operation } from "../bus.wire";

export function toGroupOperation(stations: ReadonlyArray<{ operation: Operation }>): Operation {
  if (stations.some(({ operation }) => operation === "running")) return "running";
  return stations.length > 0 && stations.every(({ operation }) => operation === "ended") ? "ended" : "noData";
}
