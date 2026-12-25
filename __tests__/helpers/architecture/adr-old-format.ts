import { parseDoc, type ParsedDoc, type Table } from "./markdown";
import { checkCommon, collect, DECISIONS_HEADING, show, type AdrOptions, type Card, type Report } from "./adr-format";
import { checkEveryLine, maskCode } from "./adr-korean";

export const CARD_LABELS = ["결정", "근거", "감수", "기각"] as const;
export const INDEX_MIN_CARDS = 4;

const HEAD_LABELS = ["문제", "결정", "측정"] as const;
const REQUIRED_HEAD_LABELS = 2;
const INDEX_HEADER = "ID | 결정";
const HEAD_BULLET = /^- (문제|결정|측정):\s*(.*)$/;
const CARD_BULLET = /^- (결정|근거|감수|기각):(?: (\S.*))?$/;
const OTHER_LABEL = /^- ([^\s:]+):/;
const SUB_BULLET = /^\s+[-*+] /;
const DETAILS_OPEN = /^\s*<details\b/;
const DETAILS_CLOSE = /<\/details>/;
const ENDING_TAIL = /[\s.!?。)\]"'”’」』]+$/;
const DECLARATIVE_ENDING = /[가-힣]*다$/;
const BULLET = /^\s*[-*+]\s+(.*)$/;
const LABEL = /^[^\s:]+:\s+(.*)$/;
const CONNECTIVE = /^(?:그리고|그래서|하지만|따라서|또한|그러나|즉|그런데)(?![가-힣])/;

const escapeCell = (text: string): string => text.replace(/[\\|]/g, "\\$&");

export function expectedIndexTable(cards: ReadonlyArray<Pick<Card, "id" | "title">>): string {
  return ["| ID | 결정 |", "| --- | --- |", ...cards.map((card) => `| D${card.id} | ${escapeCell(card.title)} |`)].join("\n");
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

function checkIndex(doc: ParsedDoc, cards: readonly Card[], firstSection: number, report: Report): void {
  const tables = indexTables(doc, firstSection);
  const wanted = cards.length >= INDEX_MIN_CARDS;
  const [table, ...extra] = tables;
  for (const t of extra) report(t.line, "a second index table", "keep one `| ID | 결정 |` table");
  if (table === undefined) {
    if (wanted) {
      const at = doc.headings.find((h) => h.level === 2 && h.text === DECISIONS_HEADING)?.line ?? 1;
      report(at, `${cards.length} cards need an index table, and none sits above \`## 결정\``, `add this above \`## 결정\`:\n${expectedIndexTable(cards)}`);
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
    return row.length === want.length && row.every((cell, i) => cell === want[i]);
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

function checkRepeats(cards: readonly Card[], report: Report): void {
  const seen = new Map<number, number>();
  for (const card of cards) {
    const earlier = seen.get(card.id);
    if (earlier === undefined) seen.set(card.id, card.line);
    else report(card.line, `D${card.id} repeats the card on line ${earlier}`, "give the card a D number no card uses");
  }
}

export function oldAdrViolations(text: string, opts: AdrOptions): string[] {
  return collect(opts.file, (report) => {
    const doc = parseDoc(text);
    const { titleLine, cards, firstSection } = checkCommon(doc, opts, report);
    if (titleLine !== undefined) checkHead(doc, titleLine, firstSection, report);
    checkRepeats(cards, report);
    checkIndex(doc, cards, firstSection, report);
    for (const card of cards) checkCard(doc, card, report);
  });
}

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

export function oldKoreanViolations(text: string, file: string): string[] {
  return checkEveryLine(text, file, (line, report) => {
    const ending = declarativeEnding(line);
    if (ending !== undefined) {
      report(`the line ends in the declarative ending ${JSON.stringify(ending)}`, "end the line in a noun or in ~함 or ~음, never ~한다, ~이다, ~했다 or ~합니다");
    }
    const connective = leadingConnective(line);
    if (connective !== undefined) {
      report(`the bullet starts with the connective ${JSON.stringify(connective)}`, "drop the connective; put a reason in 근거 and keep one fact per line");
    }
  });
}
