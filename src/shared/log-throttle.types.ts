export interface LogThrottle {
  take(key: string): { suppressed: number } | null;
}
