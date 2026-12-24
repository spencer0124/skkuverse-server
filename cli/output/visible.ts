/** What prints as nothing, as a blank that is no space, or as an order to the terminal. */
const UNSEEN = /[\p{C}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}\u2800]|(?! )\p{Zs}/gu;

/** Letters put together from parts, which look the same as the one letter they stand for. */
const PARTS = /[\p{M}\u1100-\u11ff\ua960-\ua97f\ud7b0-\ud7ff]/gu;

const escaped = (text: string): string => [...Array(text.length).keys()].map((i) => `\\u${text.charCodeAt(i).toString(16).padStart(4, "0")}`).join("");

/** The text with every character nobody could see written as JSON writes one, so it still parses where it was JSON. */
export function visible(text: string): string {
  const shown = text.replace(UNSEEN, escaped);
  return shown === shown.normalize("NFC") ? shown : shown.replace(PARTS, escaped);
}

export const invisibleIn = (text: string): boolean => visible(text) !== text;
