import type { HsscSegment } from "./bus-realtime-hssc-eta.types";

// docs/decisions/0018-hssc-arrival-estimates.md
export const SEGMENTS_BY_SEQ: readonly HsscSegment[] = [
  { dwellSeconds: 174, travelSeconds: 30 },
  { dwellSeconds: 12, travelSeconds: 70 },
  { dwellSeconds: 63, travelSeconds: 28 },
  { dwellSeconds: 30, travelSeconds: 57 },
  { dwellSeconds: 33, travelSeconds: 30 },
  { dwellSeconds: null, travelSeconds: 21 },
  { dwellSeconds: 24, travelSeconds: 54 },
  { dwellSeconds: 24, travelSeconds: 111 },
  { dwellSeconds: 24, travelSeconds: 94 },
  { dwellSeconds: 21, travelSeconds: 24 },
  { dwellSeconds: 12, travelSeconds: 81 },
];

// seq 5 is the turnaround, where a lap starts and a bus lays over for an unpredictable time.
export const TURNAROUND_SEQ = 5;

export const MAX_OVERDUE_SECONDS = 120;

// seq 10 reports its departure as LEFT_LAST, every other stop as LEFT.
export const DEPARTURE_INOUTS: readonly string[] = ["LEFT", "LEFT_LAST"];
