import path from "path";
import { CODE_SPAN, parseDoc, withoutCodeSpans, type DocLine, type ParsedDoc, type Table } from "./module-docs";

export const ADR_DIR = "docs/decisions";
export const ADR_TEMPLATE = `${ADR_DIR}/_template.md`;
export const CARD_LABELS = ["결정", "근거", "감수", "기각"] as const;
export const INDEX_MIN_CARDS = 4;

const HEAD_LABELS = ["문제", "결정", "측정"] as const;
const REQUIRED_HEAD_LABELS = 2;
const DECISIONS_HEADING = "결정";
const INDEX_HEADER = "ID | 결정";
const ADR_FILE = /^(\d{4})-[a-z0-9]+(?:-[a-z0-9]+)*\.md$/;
const TITLE = /^(\d{4}|NNNN)\. (\S.*)$/;
const CARD_HEADING = /^D([1-9]\d*)\. (\S.*)$/;
const HEAD_BULLET = /^- (문제|결정|측정):\s*(.*)$/;
const CARD_BULLET = /^- (결정|근거|감수|기각):(?: (\S.*))?$/;
const OTHER_LABEL = /^- ([^\s:]+):/;
const SUB_BULLET = /^\s+[-*+] /;
const DETAILS_OPEN = /^\s*<details\b/;
const DETAILS_CLOSE = /<\/details>/;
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

type Report = (line: number, problem: string, fix: string) => void;

const escapeCell = (text: string): string => text.replace(/[\\|]/g, "\\$&");
const show = (value: string): string => JSON.stringify(value);

export function expectedIndexTable(cards: ReadonlyArray<Pick<Card, "id" | "title">>): string {
  return ["| ID | 결정 |", "| --- | --- |", ...cards.map((card) => `| D${card.id} | ${escapeCell(card.title)} |`)].join("\n");
}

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
  if (doc.frontmatter !== undefined) report(1, "the file has frontmatter", "delete the --- block; an ADR carries no frontmatter");
}

function checkHeadings(doc: ParsedDoc, report: Report): { decisions: number | undefined; cards: Card[] } {
  let decisions: number | undefined;
  const cards: Card[] = [];
  const seen = new Map<number, number>();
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
    const earlier = seen.get(id);
    if (earlier === undefined) seen.set(id, h.line);
    else report(h.line, `D${id} repeats the card on line ${earlier}`, "give the card a D number no card uses, and never renumber an existing card");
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

function indexTables(doc: ParsedDoc, firstSection: number): Table[] {
  return doc.tables.filter((t) => t.header === INDEX_HEADER && t.line < firstSection);
}

function tableLines(table: Table): number[] {
  return Array.from({ length: table.rows.length + 2 }, (_, i) => table.line + i);
}

function checkHead(doc: ParsedDoc, titleLine: number, firstSection: number, report: Report): void {
  const tables = doc.tables.filter((t) => t.line > titleLine && t.line < firstSection);
  const inTable = new Set(tables.flatMap(tableLines));
  const firstTable = Math.min(...tables.map((t) => t.line), firstSection);
  const loose = doc.lines.filter((l) => l.kind === "prose" && l.lineNumber > titleLine && l.lineNumber < firstSection && l.text.trim() !== "" && !inTable.has(l.lineNumber));
  const head = loose.filter((l) => l.lineNumber < firstTable);
  for (const l of loose.filter((line) => line.lineNumber > firstTable)) {
    report(l.lineNumber, `text between the index table and \`## 결정\`: ${show(l.text.trim())}`, "delete it; only the index table sits there");
  }
  let next = 0;
  for (const l of head) {
    const bullet = HEAD_BULLET.exec(l.text);
    if (bullet === null) {
      report(l.lineNumber, `the head line ${show(l.text.trim())} is not a 문제, 결정 or 측정 bullet`, "keep the head to `- 문제: …`, `- 결정: …` and an optional `- 측정: …`, one line each");
      continue;
    }
    const label = bullet[1]!;
    const index = HEAD_LABELS.indexOf(label as (typeof HEAD_LABELS)[number]);
    if (index < next) {
      report(l.lineNumber, `the head label ${label} repeats or comes out of order`, "order the head 문제, 결정, 측정, each at most once");
      continue;
    }
    if (index > next && next < REQUIRED_HEAD_LABELS) {
      report(l.lineNumber, `the head lacks \`- ${HEAD_LABELS[next]}:\` before \`- ${label}:\``, `add \`- ${HEAD_LABELS[next]}: …\` above this line`);
    }
    next = index + 1;
    if (bullet[2]!.trim() === "") report(l.lineNumber, `the head label ${label} has no text`, "write the text after the colon, on the same line");
  }
  if (next < REQUIRED_HEAD_LABELS) {
    const missing = HEAD_LABELS.slice(next, REQUIRED_HEAD_LABELS).map((label) => `\`- ${label}: …\``);
    report(head[head.length - 1]?.lineNumber ?? titleLine, `the head lacks ${missing.join(" and ")}`, `add ${missing.join(" and ")} under the title`);
  }
}

function checkGap(doc: ParsedDoc, decisions: number | undefined, cards: readonly Card[], report: Report): void {
  if (decisions === undefined) return;
  const firstCard = Math.min(...cards.filter((c) => c.line > decisions).map((c) => c.line), doc.lines.length + 1);
  for (const l of doc.lines.filter((line) => line.kind === "prose" && line.lineNumber > decisions && line.lineNumber < firstCard && line.text.trim() !== "")) {
    report(l.lineNumber, `text between \`## 결정\` and the first card: ${show(l.text.trim())}`, "move it into a card or delete it");
  }
}

function checkIndex(doc: ParsedDoc, cards: readonly Card[], firstSection: number, opts: AdrOptions, report: Report): void {
  const tables = indexTables(doc, firstSection);
  const template = opts.template === true;
  const wanted = template || cards.length >= INDEX_MIN_CARDS;
  const [table, ...extra] = tables;
  for (const t of extra) report(t.line, "a second index table", "keep one `| ID | 결정 |` table");
  if (table === undefined) {
    if (wanted) {
      const at = doc.headings.find((h) => h.level === 2 && h.text === DECISIONS_HEADING)?.line ?? 1;
      const why = template ? "the template shows the index table" : `${cards.length} cards need an index table`;
      report(at, `${why}, and none sits above \`## 결정\``, `add this above \`## 결정\`:\n${expectedIndexTable(cards)}`);
    }
    return;
  }
  if (!wanted) {
    report(table.line, `an index table with ${cards.length} cards; the table appears from ${INDEX_MIN_CARDS} cards`, "delete the index table");
    return;
  }
  const expected = cards.map((card) => [`D${card.id}`, escapeCell(card.title)]);
  const same = (row: readonly string[] | undefined, want: readonly string[] | undefined): boolean => {
    if (row === undefined || want === undefined) return row === want;
    return row.length === want.length && row.every((cell, i) => (template && i === 1 ? true : cell === want[i]));
  };
  const rows = table.rows.map((row) => row.map((cell) => cell.trim()));
  const length = Math.max(rows.length, expected.length);
  for (let i = 0; i < length; i++) {
    if (same(rows[i], expected[i])) continue;
    const found = rows[i] === undefined ? "no row" : `\`| ${rows[i]!.join(" | ")} |\``;
    const want = expected[i] === undefined ? "no row" : `\`| ${expected[i]!.join(" | ")} |\``;
    report(
      table.line + 2 + Math.min(i, table.rows.length - 1),
      `index row ${i + 1} is ${found}, expected ${want}`,
      `replace the index table with:\n${expectedIndexTable(cards)}`,
    );
    return;
  }
}

function checkCard(doc: ParsedDoc, card: Card, report: Report): void {
  const seen = new Set<string>();
  let label: string | undefined;
  let details: "none" | "open" | "closed" = "none";
  let opened = card.line;
  for (const l of doc.lines.slice(card.line, card.end)) {
    if (l.kind !== "prose" || l.text.trim() === "") continue;
    if (details === "open") {
      if (DETAILS_CLOSE.test(l.text)) details = "closed";
      continue;
    }
    if (details === "closed") {
      report(l.lineNumber, `text after </details>: ${show(l.text.trim())}`, "move the line above `<details>`; the block ends the card");
      details = "none";
    }
    if (DETAILS_OPEN.test(l.text)) {
      details = DETAILS_CLOSE.test(l.text) ? "closed" : "open";
      opened = l.lineNumber;
      continue;
    }
    const bullet = CARD_BULLET.exec(l.text);
    if (bullet !== null) {
      label = bullet[1]!;
      seen.add(label);
      if (bullet[2] === undefined) report(l.lineNumber, `\`- ${label}:\` has no text`, "write the text after the colon, on the same line");
      continue;
    }
    if (/^- /.test(l.text)) {
      const other = OTHER_LABEL.exec(l.text)?.[1];
      const known = CARD_LABELS.find((name) => l.text.startsWith(`- ${name}:`));
      if (known !== undefined) {
        const empty = l.text.slice(`- ${known}:`.length).trim() === "";
        if (empty) report(l.lineNumber, `\`- ${known}:\` has no text`, "write the text after the colon, on the same line");
        else report(l.lineNumber, `\`- ${known}:\` is not followed by a space`, "put one space after the colon");
      } else if (other !== undefined) report(l.lineNumber, `the card label ${other} is not allowed`, `use only ${CARD_LABELS.join(", ")}; 측정 belongs to the head`);
      else report(l.lineNumber, `the bullet ${show(l.text.trim())} has no label`, `start it with ${CARD_LABELS.map((name) => `\`- ${name}:\``).join(", ")}`);
      label = undefined;
      continue;
    }
    if (SUB_BULLET.test(l.text)) {
      if (label === "근거") report(l.lineNumber, "근거 has a sub-bullet", "write 근거 as one line; move the extra facts to 결정 sub-bullets");
      else if (label === undefined) report(l.lineNumber, "a sub-bullet with no label above it", "put it under a `- 결정:`, `- 감수:` or `- 기각:` bullet");
      continue;
    }
    report(l.lineNumber, `the card line ${show(l.text.trim())} is not a labelled bullet`, "write one fact per line as a card bullet or its sub-bullet");
  }
  if (details === "open") report(opened, "<details> never closes", "close it with </details> at the end of the card");
  if (!seen.has("결정")) report(card.line, `D${card.id} has no \`- 결정:\` bullet`, "add `- 결정: …`, the one required card field");
}

function checkLinksAndPaths(doc: ParsedDoc, report: Report): void {
  for (const l of doc.lines.filter((line): line is DocLine => line.kind === "prose")) {
    const prose = withoutCodeSpans(l.text);
    const link = MARKDOWN_LINK.exec(prose)?.[0] ?? LINK_DEFINITION.exec(prose)?.[0] ?? AUTOLINK.exec(prose)?.[0];
    if (link !== undefined) report(l.lineNumber, `the markdown link ${show(link.trim())}`, "write the name as plain text; cite another decision as `ADR 0019 D5`, with no link");
    for (const token of repoPathsIn(l.text.replace(CODE_SPAN, (span) => span.replace(/^`+|`+$/g, " ")))) {
      report(l.lineNumber, `the repository path ${show(token)}`, "name what it holds (the module, class or constant) instead of where it lives");
    }
  }
}

export function adrViolations(text: string, opts: AdrOptions): string[] {
  const doc = parseDoc(text);
  const found: Finding[] = [];
  const report: Report = (line, problem, fix) => found.push({ line, text: `${opts.file}:${line}: ${problem}. Fix: ${fix}` });
  checkFrontmatter(doc, report);
  const titleLine = checkTitle(doc, opts, report);
  const { decisions, cards } = checkHeadings(doc, report);
  const firstSection = doc.headings.find((h) => h.level > 1)?.line ?? doc.lines.length + 1;
  if (titleLine !== undefined) checkHead(doc, titleLine, firstSection, report);
  checkGap(doc, decisions, cards, report);
  checkIndex(doc, cards, firstSection, opts, report);
  for (const card of cards) checkCard(doc, card, report);
  checkLinksAndPaths(doc, report);
  return found.sort((a, b) => a.line - b.line).map((f) => f.text);
}

export function exemptionViolations(adrFiles: readonly string[], conventionsText: string): string[] {
  const parsed = JSON.parse(conventionsText) as { frontmatterExempt?: unknown };
  const listed = new Set(Array.isArray(parsed.frontmatterExempt) ? parsed.frontmatterExempt : []);
  const line = conventionsText.split("\n").findIndex((l) => l.includes('"frontmatterExempt"')) + 1;
  return adrFiles
    .filter((file) => !listed.has(file))
    .map((file) => `.conventions.json:${line || 1}: ${file} is not in frontmatterExempt. Fix: add ${show(file)} to the frontmatterExempt list, sorted, in the commit that creates the ADR`);
}
