import type { CountdownRow } from "../subway.types";

const isSameCountdown = (known: CountdownRow, row: CountdownRow): boolean =>
  known.trainNo === row.trainNo && known.platformId === row.platformId && known.remainingSec === row.remainingSec;

export function toFirstPublishedRows(previous: readonly CountdownRow[], rows: readonly CountdownRow[]): CountdownRow[] {
  return rows.map((row) => {
    const first = previous.find((known) => isSameCountdown(known, row) && known.generatedAt < row.generatedAt);
    return first ? { ...row, generatedAt: first.generatedAt } : row;
  });
}
