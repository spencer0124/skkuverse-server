import { z } from "zod";
import { parseKstStamp } from "../../../shared/kst-date.util";

const decimal = z.string().regex(/^-?\d+(?:\.\d+)?$/, "must be a decimal").transform(Number);

const DATA_TM_FORMAT = "YYYYMMDDHHmmss";
const kstDataTm = z.string().transform((value, ctx) => {
  const sentAt = parseKstStamp(value, DATA_TM_FORMAT);
  if (sentAt !== null) return sentAt;
  ctx.addIssue({ code: "custom", path: [], message: "must be yyyyMMddHHmmss" });
  return z.NEVER;
});

export const topisPosition = z.object({
  vehId: z.string().min(1),
  gpsX: decimal,
  gpsY: decimal,
  sectOrd: z.string().regex(/^\d+$/, "must be a whole number").transform(Number),
  dataTm: kstDataTm,
});

export const topisPositionList = z.object({
  msgHeader: z.object({ headerCd: z.string(), headerMsg: z.string().nullish() }),
  msgBody: z.object({ itemList: z.union([z.array(z.unknown()), z.record(z.string(), z.unknown())]).nullish() }).nullish(),
});
