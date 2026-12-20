export const MAX_EMPTY_LINE_MS = 30 * 60_000;

export const MAX_EMPTY_CRAWL_GAP_MS = 10 * 60_000;

export const ALL_LINES_PAGE = "0";

export const TRAIN_CLASS_BY_LINE: ReadonlyMap<string, RegExp> = new Map([
  ["2", /^T\d{4}_[YN]_([1-6])_/],
  ["8", /^T\d{4}_[012]_([01])_/],
]);

export const DEFAULT_TRAIN_CLASS = /^T\d{4}_[YN]_([12])_/;

export const MIN_BRANCH_DIRECTION_DIGIT = 3;
