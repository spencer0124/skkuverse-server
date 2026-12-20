import type { LaneHours, LaneStrategies } from "./bus-eta-lane.types";

export const LANE_HOURS: LaneHours = { from: "07:00", to: "21:00" };

export const LANE_STRATEGIES: LaneStrategies = {
  "campus-inja": {
    regular: { strategy: "busLane", direction: "southbound" },
    hakbu: { strategy: "busLane", direction: "southbound" },
  },
  "campus-jain": {
    regular: { strategy: "busLane", direction: "northbound" },
    hakbu: { strategy: "busLane", direction: "northbound" },
  },
};

export const MAX_ENTRY_EXIT_OFFSET_M = 500;

export const BUS_LANE_CORRIDOR_DATASET = "bus-lane-corridor";

export const BUS_LANE_CORRIDOR_LOG_INTERVAL_MS = 60_000;
