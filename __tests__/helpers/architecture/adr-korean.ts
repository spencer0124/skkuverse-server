import { CODE_SPAN, parseDoc } from "./markdown";

export const MAX_DISPLAY_WIDTH = 120;
export const MAX_SENTENCES = 2;

const CODE_MASK = "\u0000";
const LABELLED = /^- (문제|결정|이유|예|제외|한계): (.*)$/;
const SENTENCE_BREAK = /(?<=[.!?][)"'”’」』]?)\s+/;
const SENTENCE_TAIL = /(?:[\s.!?"'”’」』]|\([^()]*\))+$/;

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

export function bannedWords(line: string): string[] {
  const text = maskCode(line);
  return BANNED_WORDS.filter(([, pattern]) => pattern.test(text)).map(([word]) => word);
}

export const sentencesOf = (text: string): string[] => maskCode(text).trim().split(SENTENCE_BREAK).filter((s) => s !== "");

export const endsInDa = (sentence: string): boolean => maskCode(sentence).replace(SENTENCE_TAIL, "").endsWith("다");

type ReportLine = (problem: string, fix: string) => void;

export function checkEveryLine(text: string, file: string, check: (line: string, report: ReportLine) => void): string[] {
  const out: string[] = [];
  for (const l of parseDoc(text).lines) {
    if (l.kind !== "prose" || l.text.trim() === "") continue;
    const report: ReportLine = (problem, fix) => out.push(`${file}:${l.lineNumber}: ${problem}. Fix: ${fix}`);
    check(l.text, report);
    const width = displayWidth(l.text);
    if (width > MAX_DISPLAY_WIDTH) {
      report(`the line is ${width} wide, over ${MAX_DISPLAY_WIDTH}; Hangul counts 2`, "shorten it, or split it into two lines");
    }
    for (const word of bannedWords(l.text)) {
      report(`the banned word ${JSON.stringify(word)} outside a code span`, "delete it, or put the term in backticks when it names code");
    }
  }
  return out;
}

export function koreanViolations(text: string, file: string): string[] {
  return checkEveryLine(text, file, (line, report) => {
    const [, label, body] = LABELLED.exec(line) ?? [];
    const parts = line.startsWith("|") ? line.split(/(?<!\\)\|/) : [body ?? line];
    const most = Math.max(...parts.map((part) => sentencesOf(part).length));
    if (most > MAX_SENTENCES) report(`${most} sentences in one line`, `keep a line or a cell to ${MAX_SENTENCES} sentences; cut one, or give it its own line`);
    if (body === undefined) return;
    const sentences = sentencesOf(body);
    const checked = label === "제외" ? sentences.slice(-1) : sentences;
    if (checked.some((sentence) => !endsInDa(sentence))) {
      report(`${label} holds a sentence that does not end in ~다`, "write full sentences that end in ~다; only the option that opens 제외 may be a phrase");
    }
  });
}
