export interface HsscFeedEventDoc {
  lineNo: string;
  seq: number;
  stopNo: string;
  stopName: string;
  inout: string;
  getDate: Date;
  rawGetDate: string;
  polledAt: Date;
}
