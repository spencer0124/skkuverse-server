// Imports nothing: the data CLI's launcher loads this, and a package it loaded would escape its check against the release.
const KST_OFFSET_MS = 9 * 60 * 60 * 1000;

export function withKstOffset(localDateTime: string): string {
  return `${localDateTime}+09:00`;
}

// A fixed +09:00, not the Asia/Seoul zone with its past offsets, so the text always reads back as the same instant.
export function toKstOffsetText(instant: Date): string {
  return withKstOffset(new Date(instant.getTime() + KST_OFFSET_MS).toISOString().replace(/(?:\.000)?Z$/, ""));
}
