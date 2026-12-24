import type { Json } from "./kind";

/** `from` and `until` as texts, so that a window is plain JSON; null is unbounded, which only a window that is off may be. */
export type FestivalWindow = { enabled: boolean; from: string | null; until: string | null };

export interface Stretch {
  fromMs: number;
  untilMs: number;
}

export const stretchOf = ({ from, until }: FestivalWindow): Stretch => ({ fromMs: from === null ? -Infinity : Date.parse(from), untilMs: until === null ? Infinity : Date.parse(until) });

/** Whether it shows the festival now, or will. */
export const isAhead = (window: FestivalWindow | (Json & null) | null, now: Date): window is FestivalWindow => window !== null && window.enabled && stretchOf(window).untilMs > now.getTime();
