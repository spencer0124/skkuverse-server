import type { TrainState } from "../subway.types";

export const STATE_STEPS: Readonly<Record<TrainState, number>> = { approaching: 0, arrived: 1, departed: 2 };

export const MAX_ROW_AHEAD_MS = 5 * 60_000;

export const MISSING_TRAIN_HOLD_MS = 15 * 60_000;

export const PASSED_TRAIN_HOLD_MS = 47 * 60_000;

export const MAX_COUNTDOWN_SOURCE_AGE_MS = 90_000;

export const MAX_TRAINS_PER_DIRECTION = 3;
