const MINUTE_MS = 60 * 1000;
const HOUR_MS = 60 * MINUTE_MS;

export function durationText(ms: number): string {
  if (ms >= HOUR_MS) return Math.round(ms / HOUR_MS) === 1 ? "an hour" : `${Math.round(ms / HOUR_MS)} hours`;
  const minutes = Math.max(1, Math.round(ms / MINUTE_MS));
  return minutes === 1 ? "a minute" : `${minutes} minutes`;
}
