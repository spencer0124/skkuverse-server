type HsscFeedInout = "ENTERED" | "LEFT" | "LEFT_LAST" | "EMERGENCY" | (string & {});

export interface HsscFeedEventDoc {
  lineNo: string;
  seq: number;
  stopNo: string;
  stopName: string;
  inout: HsscFeedInout;
  getDate: Date;
  rawGetDate: string;
  polledAt: Date;
}
