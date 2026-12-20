export const MAX_EMPTY_LINE_MS = 30 * 60_000;

export const MAX_EMPTY_CRAWL_GAP_MS = 10 * 60_000;

// `line=0` answers the blocks of lines 1 to 8 in one page.
export const ALL_LINES_PAGE = "0";

// A train div's class is `T<station code>_<flag>_<direction digit>_`, written `Y`/`N` and `1`/`2`, but line 2 numbers its
// branch trains' directions 3 to 6 and line 8 writes `0`-`2` and `0`/`1`.
export const TRAIN_CLASS_BY_LINE: ReadonlyMap<string, RegExp> = new Map([
  ["2", /^T\d{4}_[YN]_([1-6])_/],
  ["8", /^T\d{4}_[012]_([01])_/],
]);

export const DEFAULT_TRAIN_CLASS = /^T\d{4}_[YN]_([12])_/;

export const MIN_BRANCH_DIRECTION_DIGIT = 3;
