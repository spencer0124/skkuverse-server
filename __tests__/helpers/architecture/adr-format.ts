import path from "path";
import { CODE_SPAN, parseDoc, withoutCodeSpans, type DocLine, type ParsedDoc } from "./markdown";

export const ADR_DIR = "docs/decisions";
export const ADR_TEMPLATE = `${ADR_DIR}/_template.md`;
export const HEAD_LABELS = ["문제", "결정"] as const;
export const CARD_LABELS = ["결정", "이유", "예", "제외", "한계"] as const;
export const MAX_CARDS = 7;
export const MAX_TABLE_ROWS = 7;
export const DECISIONS_HEADING = "결정";

const RETIRED_LABELS: Readonly<Record<string, string>> = { 근거: "이유", 감수: "한계", 기각: "제외" };
const QUESTION_ENDING = /(?:[가까나면은는지]|언제|어디|무엇|누구|얼마|왜|어떻게)\??$/;
const ADR_FILE = /^(\d{4})-[a-z0-9]+(?:-[a-z0-9]+)*\.md$/;
const TITLE = /^(\d{4}|NNNN)\. (\S.*)$/;
const CARD_HEADING = /^D([1-9]\d*)\. (\S.*)$/;
const LABELLED = /^- ([^\s:]+):(?: (\S.*))?$/;
const EMPHASIS = /[*_]|<\/?(?:b|i|em|strong)\b[^>]*>/i;
const ADR_POINTER = /(?<![A-Za-z])ADRs?[\s-]*\d+(?:\s*,?\s*D\d+)?|(?<!\d)\d{4}\s+D\d+/i;
const CARD_POINTER = /(?<![A-Za-z0-9-])D\d+(?![A-Za-z0-9])/;
const MARKDOWN_LINK = /!?\[[^\]]*\]\([^)]*\)/;
const LINK_DEFINITION = /^ {0,3}\[[^\]]+\]:\s*\S.*$/;
const AUTOLINK = /<[a-z][a-z+.-]*:[^>\s]*>/i;
const PATH_TOKEN = /[^\s`'"(),;|[\]]+/g;
const REPO_ROOTS = ["src", "docs", "__tests__", "scripts", "config", "contracts", "exported", ".github", ".claude", "dist", "deploy"];
const FILE_EXTENSIONS = ["ts", "tsx", "mts", "cts", "json", "jsonc", "md", "yml", "yaml", "sh", "py", "mjs", "cjs", "toml"];
const BARE_FILE = new RegExp(`^[\\w@.-]+\\.(?:${FILE_EXTENSIONS.join("|")})$`);
const SLASH_FILE = new RegExp(`\\.(?:${[...FILE_EXTENSIONS, "js"].join("|")})$`);

export interface AdrOptions {
  file: string;
  template?: boolean;
}

export interface Card {
  id: number;
  title: string;
  line: number;
  end: number;
}

interface Finding {
  line: number;
  text: string;
}

export type Report = (line: number, problem: string, fix: string) => void;

export const show = (value: string): string => JSON.stringify(value);

export const isAdrFile = (rel: string): boolean => path.posix.dirname(rel) === ADR_DIR && ADR_FILE.test(path.posix.basename(rel));

export function repoPathsIn(line: string): string[] {
  return (line.match(PATH_TOKEN) ?? [])
    .map((token) => token.replace(/[.:!?]+$/, ""))
    .filter((token) => !token.includes("://") && !token.startsWith("/") && !token.startsWith("@"))
    .filter((token) => {
      const segments = token.split("/").filter((s) => s !== "" && s !== "." && s !== "..");
      if (segments.length === 0) return false;
      if (segments.length === 1) return !token.includes("/") && BARE_FILE.test(token);
      return REPO_ROOTS.includes(segments[0]!) || SLASH_FILE.test(segments[segments.length - 1]!);
    });
}

function fileNumber(file: string, template: boolean): string | undefined {
  const base = path.posix.basename(file);
  if (template) return base === "_template.md" ? "NNNN" : undefined;
  return ADR_FILE.exec(base)?.[1];
}

function checkTitle(doc: ParsedDoc, opts: AdrOptions, report: Report): number | undefined {
  const template = opts.template === true;
  const number = fileNumber(opts.file, template);
  if (number === undefined) {
    const expected = template ? "_template.md" : "NNNN-<slug>.md with four digits and lowercase words";
    report(1, `the file name ${show(path.posix.basename(opts.file))} does not follow the ADR file name`, `rename it to ${expected}`);
  }
  const h1s = doc.headings.filter((h) => h.level === 1);
  const first = h1s[0];
  if (first === undefined) {
    report(1, "no H1 title", "start the file with `# NNNN. <decision as a title>`");
    return undefined;
  }
  for (const extra of h1s.slice(1)) report(extra.line, `a second H1 ${show(extra.text)}`, "keep one H1, the title");
  const firstContent = doc.lines.find((l) => l.kind !== "frontmatter" && l.text.trim() !== "");
  if (firstContent !== undefined && firstContent.lineNumber !== first.line) {
    report(firstContent.lineNumber, "the title is not the first line", "put `# NNNN. <title>` first, with nothing above it");
  }
  const parsed = TITLE.exec(first.text);
  if (parsed === null) {
    report(first.line, `the title ${show(first.text)} lacks the form "NNNN. <title>"`, "write `# NNNN. <decision as a title>`");
  } else if (number !== undefined && parsed[1] !== number) {
    report(first.line, `the title number ${parsed[1]} differs from the file name number ${number}`, `write the title as \`# ${number}. …\` or rename the file`);
  }
  return first.line;
}

function checkFrontmatter(doc: ParsedDoc, report: Report): void {
  if (doc.hasFrontmatter) report(1, "the file has frontmatter", "delete the --- block; an ADR carries no frontmatter");
}

function checkHeadings(doc: ParsedDoc, report: Report): { decisions: number | undefined; cards: Card[] } {
  let decisions: number | undefined;
  const cards: Card[] = [];
  for (const [index, h] of doc.headings.entries()) {
    if (h.level === 1) continue;
    const end = (doc.headings[index + 1]?.line ?? doc.lines.length + 1) - 1;
    if (h.level === 2) {
      if (h.text !== DECISIONS_HEADING) report(h.line, `the H2 ${show(h.text)} is not allowed`, "the only H2 is `## 결정`; move its content into the head or a card");
      else if (decisions !== undefined) report(h.line, "a second `## 결정`", `delete it; the first is on line ${decisions}`);
      else decisions = h.line;
      continue;
    }
    const card = h.level === 3 ? CARD_HEADING.exec(h.text) : null;
    if (card === null) {
      const heading = `${"#".repeat(h.level)} ${h.text}`;
      report(h.line, `the heading ${show(heading)} is not a card`, "write a card as `### D<n>. <title>`, and use no heading deeper than H3");
      continue;
    }
    const id = Number(card[1]);
    cards.push({ id, title: card[2]!, line: h.line, end });
    const next = doc.lines[h.line];
    if (next === undefined || next.text.trim() !== "") {
      report(h.line, `no blank line after ${show(`### ${h.text}`)}`, "add an empty line under the card heading");
    }
  }
  if (decisions === undefined) {
    report(doc.lines.length || 1, "no `## 결정` heading", "add `## 결정` above the first card");
  } else {
    for (const card of cards.filter((c) => c.line < decisions!)) {
      report(card.line, `D${card.id} sits above \`## 결정\``, `move the card below the \`## 결정\` on line ${decisions}`);
    }
  }
  return { decisions, cards };
}

function checkGap(doc: ParsedDoc, decisions: number | undefined, cards: readonly Card[], report: Report): void {
  if (decisions === undefined) return;
  const firstCard = Math.min(...cards.filter((c) => c.line > decisions).map((c) => c.line), doc.lines.length + 1);
  for (const l of doc.lines.filter((line) => line.kind === "prose" && line.lineNumber > decisions && line.lineNumber < firstCard && line.text.trim() !== "")) {
    report(l.lineNumber, `text between \`## 결정\` and the first card: ${show(l.text.trim())}`, "move it into a card or delete it");
  }
}

function checkLinksAndPaths(doc: ParsedDoc, report: Report): void {
  for (const l of doc.lines.filter((line): line is DocLine => line.kind === "prose")) {
    const prose = withoutCodeSpans(l.text);
    const link = MARKDOWN_LINK.exec(prose)?.[0] ?? LINK_DEFINITION.exec(prose)?.[0] ?? AUTOLINK.exec(prose)?.[0];
    if (link !== undefined) report(l.lineNumber, `the markdown link ${show(link.trim())}`, "write what the reader needs from it as plain text, with no link");
    for (const token of repoPathsIn(l.text.replace(CODE_SPAN, (span) => span.replace(/^`+|`+$/g, " ")))) {
      report(l.lineNumber, `the repository path ${show(token)}`, "name what it holds (the module, class or constant) instead of where it lives");
    }
  }
}

function checkEmphasis(doc: ParsedDoc, report: Report): void {
  for (const l of doc.lines.filter((line) => line.kind === "prose")) {
    const mark = EMPHASIS.exec(withoutCodeSpans(l.text))?.[0];
    if (mark !== undefined) {
      report(l.lineNumber, `${show(mark)} outside a code span marks bold or italic`, "delete the mark; put a name that holds `*` or `_` in backticks");
    }
  }
}

export interface CommonParts {
  titleLine: number | undefined;
  cards: Card[];
  firstSection: number;
}

export function checkCommon(doc: ParsedDoc, opts: AdrOptions, report: Report): CommonParts {
  checkFrontmatter(doc, report);
  const titleLine = checkTitle(doc, opts, report);
  const { decisions, cards } = checkHeadings(doc, report);
  checkGap(doc, decisions, cards, report);
  checkLinksAndPaths(doc, report);
  checkEmphasis(doc, report);
  return { titleLine, cards, firstSection: doc.headings.find((h) => h.level > 1)?.line ?? doc.lines.length + 1 };
}

export function collect(file: string, check: (report: Report) => void): string[] {
  const found: Finding[] = [];
  check((line, problem, fix) => found.push({ line, text: `${file}:${line}: ${problem}. Fix: ${fix}` }));
  return found.sort((a, b) => a.line - b.line).map((f) => f.text);
}

function checkPointers(doc: ParsedDoc, titleLine: number | undefined, cards: readonly Card[], report: Report): void {
  const titles = new Map(cards.map((card) => [card.line, card.title]));
  for (const l of doc.lines.filter((line) => line.lineNumber !== titleLine)) {
    const text = titles.get(l.lineNumber) ?? l.text;
    const pointer = ADR_POINTER.exec(text)?.[0] ?? CARD_POINTER.exec(l.kind === "prose" ? withoutCodeSpans(text) : text)?.[0];
    if (pointer !== undefined) report(l.lineNumber, `the pointer ${show(pointer)} to a decision`, "state the fact itself here; an ADR names no other ADR and no card number");
  }
}

function checkCardNumbers(cards: readonly Card[], report: Report): void {
  const wrong = cards.findIndex((card, i) => card.id !== i + 1);
  if (wrong >= 0) report(cards[wrong]!.line, `card ${wrong + 1} is numbered D${cards[wrong]!.id}`, "number the cards D1, D2, D3 in their order, with no gap");
}

const isLabel = (label: string | undefined, labels: readonly string[]): label is string => label !== undefined && labels.includes(label);

function checkHead(doc: ParsedDoc, titleLine: number, firstSection: number, report: Report): void {
  const lines = doc.lines.filter((l) => l.lineNumber > titleLine && l.lineNumber < firstSection);
  const labels: string[] = [];
  let lastBullet = titleLine;
  for (const l of lines.filter((line) => line.kind === "prose" && line.text.trim() !== "")) {
    const [, label, text] = LABELLED.exec(l.text) ?? [];
    if (!isLabel(label, HEAD_LABELS)) {
      report(l.lineNumber, `the head line ${show(l.text.trim())} is not a 문제 or 결정 line`, "keep the head to `- 문제: …` and `- 결정: …`, one line each, then an optional flow in one code block; move the rest into a card");
      continue;
    }
    if (text === undefined) report(l.lineNumber, `\`- ${label}:\` has no text`, "write the text after the colon and one space, on the same line");
    labels.push(label);
    lastBullet = l.lineNumber;
  }
  if (labels.join() !== HEAD_LABELS.join()) {
    report(titleLine, `the head holds ${labels.length === 0 ? "no label" : labels.join(", ")}, expected 문제, 결정`, "write `- 문제: …` and then `- 결정: …` under the title, each once");
  }
  const blocks = lines.filter((l) => l.kind === "fence" && doc.lines[l.lineNumber - 2]?.kind !== "fence");
  for (const block of blocks.slice(1)) report(block.lineNumber, "a second code block in the head", "keep one flow; move the rest into a card or delete it");
  if (blocks[0] !== undefined && blocks[0].lineNumber < lastBullet) report(blocks[0].lineNumber, "the flow sits above a head line", "move the code block below `- 결정: …`");
}

function strayLine(text: string): readonly [string, string] {
  const label = LABELLED.exec(text)?.[1];
  const labels = CARD_LABELS.join(", ");
  if (label !== undefined) {
    const now = RETIRED_LABELS[label];
    return [`the card label ${label} is not allowed`, now === undefined ? `use only ${labels}` : `write ${now} instead; the labels are ${labels}`];
  }
  const shown = show(text.trim());
  if (/^\s+[-*+] /.test(text)) return [`the sub-bullet ${shown}`, "write it as its own labelled line, or put the cases in a table"];
  return [`the card line ${shown} is not a labelled line`, `start it with one of ${labels} as \`- 결정: …\`, or put the cases in a table`];
}

function checkCard(doc: ParsedDoc, card: Card, report: Report): void {
  const within = (line: number): boolean => line > card.line && line <= card.end;
  const tables = doc.tables.filter((t) => within(t.line));
  const inTable = (line: number): boolean => tables.some((t) => line >= t.line && line <= t.line + t.rows.length + 1);
  const columns = new Set(tables.flatMap((t) => t.header.split(" | ")));
  const seen: string[] = [];
  let opening: string | undefined;
  for (const l of doc.lines.slice(card.line, card.end)) {
    if (l.kind === "comment" || l.text.trim() === "") continue;
    if (inTable(l.lineNumber)) {
      opening ??= "table";
      continue;
    }
    if (l.kind === "fence") {
      if (doc.lines[l.lineNumber - 2]?.kind !== "fence") report(l.lineNumber, "a code block in a card", "keep a card to labelled lines and tables; the one flow belongs under the head");
      continue;
    }
    const [, label, text] = LABELLED.exec(l.text) ?? [];
    if (!isLabel(label, CARD_LABELS)) {
      report(l.lineNumber, ...strayLine(l.text));
      continue;
    }
    if (text === undefined) report(l.lineNumber, `\`- ${label}:\` has no text`, "write the text after the colon and one space, on the same line");
    const rank = (name: string): number => (CARD_LABELS as readonly string[]).indexOf(name);
    const later = seen.find((name) => rank(name) > rank(label));
    if (later !== undefined) report(l.lineNumber, `${label} comes after ${later}`, `order the lines of a card ${CARD_LABELS.join(", ")}`);
    if (seen.includes(label)) {
      report(l.lineNumber, `a second \`- ${label}:\` in one card`, "split the question into two cards, or cut the detail; do not join the two lines into one");
    }
    opening ??= label;
    seen.push(label);
  }
  for (const table of tables.filter((t) => t.rows.length > MAX_TABLE_ROWS)) {
    report(
      table.line,
      `a table with ${table.rows.length} rows, over ${MAX_TABLE_ROWS}`,
      "keep the cases that need a different answer and cut the rest; a list of values belongs in the code, and the ADR keeps the principle behind it",
    );
  }
  if (!seen.includes("결정") && opening !== "table") {
    report(card.line, `D${card.id} does not open with its answer`, "write `- 결정: …` as the first line, or open the card with a table that answers the question");
  }
  if (!seen.includes("이유") && !seen.includes("제외") && !columns.has("이유")) {
    report(card.line, `D${card.id} gives no reason`, "add `- 이유: …`, a table column 이유, or a `- 제외: …` line that says why the other option lost");
  }
  if (!seen.includes("예") && tables.length === 0) {
    report(card.line, `D${card.id} gives no example`, "add `- 예: …` with one concrete case, or a table of the cases");
  }
}

export function adrViolations(text: string, opts: AdrOptions): string[] {
  return collect(opts.file, (report) => {
    const doc = parseDoc(text);
    const { titleLine, cards, firstSection } = checkCommon(doc, opts, report);
    if (titleLine !== undefined) checkHead(doc, titleLine, firstSection, report);
    checkCardNumbers(cards, report);
    checkPointers(doc, titleLine, cards, report);
    const extra = cards[MAX_CARDS];
    if (extra !== undefined) report(extra.line, `${cards.length} cards, over ${MAX_CARDS}`, "merge the cards that answer one question, and cut what the code shows");
    for (const card of cards) {
      if (opts.template !== true && !QUESTION_ENDING.test(withoutCodeSpans(card.title).trim())) {
        report(card.line, `the heading ${show(card.title)} is not a question`, "write the question a reader would ask, such as `누가 판단하나`; the first line of the card answers it");
      }
      checkCard(doc, card, report);
    }
  });
}
