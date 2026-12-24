export type LineKind = "frontmatter" | "fence" | "comment" | "prose";

export interface DocLine {
  lineNumber: number;
  text: string;
  kind: LineKind;
}

export interface Heading {
  level: number;
  text: string;
  line: number;
}

export interface Table {
  header: string;
  rows: string[][];
  line: number;
}

export interface ParsedDoc {
  hasFrontmatter: boolean;
  lines: DocLine[];
  headings: Heading[];
  tables: Table[];
}

const FENCE_OPEN = /^ {0,3}(`{3,}|~{3,})/;
const HEADING = /^ {0,3}(#{1,6})\s+(.*?)(?:\s+#+)?\s*$/;
const DELIMITER_ROW = /^\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)*\|?\s*$/;

function gfmRowCells(line: string): string[] {
  const inner = line.trim().replace(/^\|/, "").replace(/(?<!\\)\|$/, "");
  return inner.split(/(?<!\\)\|/).map((cell) => cell.trim());
}

const isRow = (line: DocLine | undefined): line is DocLine =>
  line !== undefined && line.kind === "prose" && /^\s{0,3}\|/.test(line.text);

export function parseDoc(text: string): ParsedDoc {
  const raw = (text.endsWith("\n") ? text.slice(0, -1) : text).split("\n");
  const lines: DocLine[] = [];
  const headings: Heading[] = [];
  let hasFrontmatter = false;
  let start = 0;
  if (raw[0] === "---") {
    const end = raw.indexOf("---", 1);
    if (end > 0) {
      hasFrontmatter = true;
      for (let i = 0; i <= end; i++) lines.push({ lineNumber: i + 1, text: raw[i]!, kind: "frontmatter" });
      start = end + 1;
    }
  }
  let fence: string | undefined;
  let inComment = false;
  for (let i = start; i < raw.length; i++) {
    const textLine = raw[i]!;
    const line: DocLine = { lineNumber: i + 1, text: textLine, kind: "prose" };
    lines.push(line);
    if (fence) {
      line.kind = "fence";
      const closing = new RegExp(`^ {0,3}${fence[0]}{${fence.length},}\\s*$`);
      if (closing.test(textLine)) fence = undefined;
      continue;
    }
    if (inComment || textLine.trimStart().startsWith("<!--")) {
      line.kind = "comment";
      const close = textLine.indexOf("-->", inComment ? 0 : textLine.indexOf("<!--") + 4);
      inComment = close < 0;
      continue;
    }
    const open = FENCE_OPEN.exec(textLine);
    if (open) {
      line.kind = "fence";
      fence = open[1]!;
      continue;
    }
    const heading = HEADING.exec(textLine);
    if (heading) headings.push({ level: heading[1]!.length, text: heading[2]!, line: line.lineNumber });
  }
  const tables: Table[] = [];
  for (let i = 0; i < lines.length; i++) {
    const head = lines[i];
    const delimiter = lines[i + 1];
    if (!isRow(head) || !isRow(delimiter) || !DELIMITER_ROW.test(delimiter.text) || isRow(lines[i - 1])) continue;
    const rows: string[][] = [];
    let j = i + 2;
    for (; isRow(lines[j]); j++) rows.push(gfmRowCells(lines[j]!.text));
    tables.push({ header: gfmRowCells(head.text).join(" | "), rows, line: head.lineNumber });
    i = j - 1;
  }
  return { hasFrontmatter, lines, headings, tables };
}

export const CODE_SPAN = /(`+)(?!`)([\s\S]*?[^`])\1(?!`)/g;
export const withoutCodeSpans = (text: string): string => text.replace(CODE_SPAN, " ");
