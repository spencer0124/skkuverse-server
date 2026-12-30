import { z } from "zod";

const KST_DATE_TIME = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;
const TRAIN_NO = /^\d{1,4}$/;
const SUBWAY_ID = /^\d{4}$/;
const STATN_ID = /^\d{10}$/;

export const seoulApiStatus = z.object({ status: z.number().int(), code: z.string().min(1) });

export const seoulPositionRow = z.object({
  trainNo: z.string().regex(TRAIN_NO),
  statnId: z.string().regex(STATN_ID),
  statnNm: z.string().min(1),
  statnTnm: z.string().min(1).nullable(),
  updnLine: z.enum(["0", "1"]),
  trainSttus: z.enum(["0", "1", "2", "3"]),
  recptnDt: z.string().regex(KST_DATE_TIME),
});

// `arvlCd` is left out: line 8 rows of trains several stations away carry `1`, arrived.
export const seoulArrivalRow = z.object({
  subwayId: z.string().regex(SUBWAY_ID),
  btrainNo: z.string().regex(TRAIN_NO),
  statnId: z.string().regex(STATN_ID),
  statnNm: z.string().min(1),
  barvlDt: z.string().regex(/^\d+$/),
  recptnDt: z.string().regex(KST_DATE_TIME),
});

export const seoulPositionBody = z.object({ errorMessage: seoulApiStatus, realtimePositionList: z.array(seoulPositionRow) });

export const seoulArrivalBody = z.object({ errorMessage: seoulApiStatus, realtimeArrivalList: z.array(seoulArrivalRow) });

export type SeoulPositionRow = z.infer<typeof seoulPositionRow>;

export type SeoulArrivalRow = z.infer<typeof seoulArrivalRow>;
