import { CODE_SPAN, parseDoc } from "./module-docs";

export const MAX_DISPLAY_WIDTH = 120;

const CODE_MASK = "\u0000";
const ENDING_TAIL = /[\s.!?。)\]"'”’」』]+$/;
const DECLARATIVE_ENDING = /[가-힣]*다$/;
const BULLET = /^\s*[-*+]\s+(.*)$/;
const LABEL = /^[^\s:]+:\s+(.*)$/;
const CONNECTIVE = /^(?:그리고|그래서|하지만|따라서|또한|그러나|즉|그런데)(?![가-힣])/;

const BANNED_WORDS: ReadonlyArray<readonly [string, RegExp]> = [
  ["Status", /(?<![A-Za-z])Status(?![A-Za-z])/],
  ["상태:", /상태:/],
  ["Updated", /(?<![A-Za-z])Updated(?![A-Za-z])/],
  ["다시 볼 조건", /다시 볼 조건/],
  ["Open:", /(?<![A-Za-z])Open:/],
  ["후속", /후속/],
  ["TODO", /(?<![A-Za-z])TODO(?![A-Za-z])/],
  ["아직", /아직/],
  ["예정", /예정/],
];

const WIDE_RANGES: ReadonlyArray<readonly [number, number]> = [
  [0x1100, 0x115f],
  [0x2e80, 0x303e],
  [0x3041, 0x33ff],
  [0x3400, 0x4dbf],
  [0x4e00, 0x9fff],
  [0xa960, 0xa97f],
  [0xac00, 0xd7a3],
  [0xf900, 0xfaff],
  [0xfe30, 0xfe6f],
  [0xff01, 0xff60],
  [0xffe0, 0xffe6],
  [0x1f300, 0x1f64f],
  [0x1f900, 0x1f9ff],
  [0x20000, 0x3fffd],
];

const ZERO_WIDTH_RANGES: ReadonlyArray<readonly [number, number]> = [
  [0x0300, 0x036f],
  [0x200b, 0x200f],
  [0x20d0, 0x20ff],
  [0xfe00, 0xfe0f],
];

const inRanges = (code: number, ranges: ReadonlyArray<readonly [number, number]>): boolean =>
  ranges.some(([from, to]) => code >= from && code <= to);

export function displayWidth(text: string): number {
  let width = 0;
  for (const char of text) {
    const code = char.codePointAt(0)!;
    if (inRanges(code, ZERO_WIDTH_RANGES)) continue;
    width += inRanges(code, WIDE_RANGES) ? 2 : 1;
  }
  return width;
}

export const maskCode = (text: string): string => text.replace(CODE_SPAN, CODE_MASK);

export function declarativeEnding(line: string): string | undefined {
  return DECLARATIVE_ENDING.exec(maskCode(line).replace(ENDING_TAIL, ""))?.[0];
}

export function leadingConnective(line: string): string | undefined {
  const bullet = BULLET.exec(maskCode(line));
  if (bullet === null) return undefined;
  const text = bullet[1]!;
  const labelled = LABEL.exec(text)?.[1];
  return CONNECTIVE.exec(text)?.[0] ?? (labelled === undefined ? undefined : CONNECTIVE.exec(labelled)?.[0]);
}

export function bannedWords(line: string): string[] {
  const text = maskCode(line);
  return BANNED_WORDS.filter(([, pattern]) => pattern.test(text)).map(([word]) => word);
}

export function koreanViolations(text: string, file: string): string[] {
  const out: string[] = [];
  for (const l of parseDoc(text).lines) {
    if (l.kind !== "prose" || l.text.trim() === "") continue;
    const report = (problem: string, fix: string): number => out.push(`${file}:${l.lineNumber}: ${problem}. Fix: ${fix}`);
    const ending = declarativeEnding(l.text);
    if (ending !== undefined) {
      report(`the line ends in the declarative ending ${JSON.stringify(ending)}`, "end the line in a noun or in ~함 or ~음, never ~한다, ~이다, ~했다 or ~합니다");
    }
    const connective = leadingConnective(l.text);
    if (connective !== undefined) {
      report(`the bullet starts with the connective ${JSON.stringify(connective)}`, "drop the connective; put a reason in 근거 and keep one fact per line");
    }
    const width = displayWidth(l.text);
    if (width > MAX_DISPLAY_WIDTH) {
      report(`the line is ${width} wide, over ${MAX_DISPLAY_WIDTH}; Hangul counts 2`, "split the fact into sub-bullets or shorten it");
    }
    for (const word of bannedWords(l.text)) {
      report(`the banned word ${JSON.stringify(word)} outside a code span`, "delete it, or put the term in backticks when it names code");
    }
  }
  return out;
}
