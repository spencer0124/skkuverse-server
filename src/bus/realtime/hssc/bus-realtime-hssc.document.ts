export interface HsscFeedEventDoc {
  lineNo: string;
  seq: number;
  stopNo: string;
  stopName: string;
  /** "ENTERED", "LEFT", "LEFT_LAST" or "EMERGENCY", stored as received. */
  inout: string;
  getDate: Date;
  rawGetDate: string;
  polledAt: Date;
}
