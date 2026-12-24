import type { Json } from "./kind";

export type FestivalWindow = { enabled: boolean; from: string | null; until: string | null };

export interface Stretch {
  fromMs: number;
  untilMs: number;
}

export const stretchOf = ({ from, until }: FestivalWindow): Stretch => ({ fromMs: from === null ? -Infinity : Date.parse(from), untilMs: until === null ? Infinity : Date.parse(until) });

export const isShowingOrUpcoming = (window: FestivalWindow | (Json & null) | null, now: Date): window is FestivalWindow => window !== null && window.enabled && stretchOf(window).untilMs > now.getTime();
