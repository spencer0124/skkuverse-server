const INVISIBLE_OR_CONTROL = /[\p{C}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}\u2800]|(?! )\p{Zs}/gu;

const COMBINING_PARTS = /[\p{M}\u1100-\u11ff\ua960-\ua97f\ud7b0-\ud7ff]/gu;

const escaped = (text: string): string => [...Array(text.length).keys()].map((i) => `\\u${text.charCodeAt(i).toString(16).padStart(4, "0")}`).join("");

export const visible = (text: string): string => text.replace(INVISIBLE_OR_CONTROL, escaped);

/** Not for a path: macOS writes Korean folder names in combining parts, and a command holds them as they are. */
export function visibleValue(json: string): string {
  const shown = visible(json);
  return shown === shown.normalize("NFC") ? shown : shown.replace(COMBINING_PARTS, escaped);
}

export const isBlank = (text: string): boolean => text.replace(INVISIBLE_OR_CONTROL, "").trim() === "";

export const invisibleIn = (text: string): boolean => visible(text) !== text;
