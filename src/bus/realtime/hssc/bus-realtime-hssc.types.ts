import type moment from "moment-timezone";

export interface HsscBusTiming {
  sequence: number;
  firstSeenAt: moment.Moment;
  dwellSeconds: number;
}

export interface HsscFeedEventTiming {
  seq: number;
  getDate: Date;
}

export interface HsscStopEvent {
  /** the feed's line_no; one line is one vehicle. */
  vehicleId: string;
  seq: number;
  inout: string;
  eventAt: Date;
  firstSeenAt: Date;
}

export interface HsscStopEvents {
  events: HsscStopEvent[];
  checkedAt: Date | null;
}
