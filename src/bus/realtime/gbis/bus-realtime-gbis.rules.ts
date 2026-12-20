import moment from "moment-timezone";
import { KST_TIME_ZONE } from "../../../shared/time-zone.constants";
import { MAX_SEATS_AGE_MS, SERVICE_WINDOW_END_MINUTE, SERVICE_WINDOW_START_MINUTE } from "./bus-realtime-gbis.constants";
import type { GatewayRefusal } from "./bus-realtime-gbis.types";

const NO_RESULT_CODE = 4;
const QUOTA_EXCEEDED_PATTERN = /LIMITED[ _]NUMBER[ _]OF[ _]SERVICE[ _]REQUESTS[ _]EXCEEDS[ _]ERROR|<returnReasonCode>22</;
const GENERIC_ERR_MSG = "SERVICE ERROR";

export function isInServiceWindow(now: Date): boolean {
  const kst = moment.tz(now, KST_TIME_ZONE);
  const minuteOfDay = kst.hours() * 60 + kst.minutes();
  return minuteOfDay >= SERVICE_WINDOW_START_MINUTE || minuteOfDay < SERVICE_WINDOW_END_MINUTE;
}

export function isFreshSeats(checkedAt: Date, now: Date): boolean {
  return now.getTime() - checkedAt.getTime() <= MAX_SEATS_AGE_MS;
}

export function toSeatsLeft(remainSeatCnt: number): number | null {
  return remainSeatCnt >= 0 ? remainSeatCnt : null;
}

export function isNoResult(resultCode: number): boolean {
  return resultCode === NO_RESULT_CODE;
}

export function toGatewayRefusal(body: unknown): GatewayRefusal | null {
  const text = typeof body === "string" ? body : (JSON.stringify(body) ?? "");
  if (!text.includes("OpenAPI_ServiceResponse")) return null;
  const field = (name: string) => (new RegExp(`<${name}>([^<]*)</${name}>`).exec(text) ?? new RegExp(`"${name}":"([^"]*)"`).exec(text))?.[1];
  const code = field("returnReasonCode");
  if (code === undefined) return null;
  const errMsg = field("errMsg");
  const message = errMsg && errMsg !== GENERIC_ERR_MSG ? errMsg : (field("returnAuthMsg") ?? errMsg ?? "");
  return { code, message };
}

export function isQuotaExceeded(body: unknown): boolean {
  const text = typeof body === "string" ? body : (JSON.stringify(body) ?? "");
  return QUOTA_EXCEEDED_PATTERN.test(text);
}
