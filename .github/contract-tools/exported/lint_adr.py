#!/usr/bin/env python3
"""Check a repository's decision records and the files that could point at them.

    lint_adr.py [--root DIR] [--only records|pointers] [--base REF]

records   every docs/decisions/*.md follows the card format, except the files still
          listed in docs/decisions/_old-format.json. That list only shrinks against
          the base branch (--base, else the pull request's base, else origin/dev or
          origin/main).
pointers  no other file names a decision record by number or by file path.

.adr.json at the root, both keys optional:
  "recordNames": "NNNN" (NNNN-<slug>.md) or "adr-NNN" (adr-NNN-<slug>.md)
  "leaveOut":    globs the pointer check skips; a docs/decisions file that is not
                 named like a record (an index) is skipped by both checks

Exit 0 when clean, 1 with findings, 2 when the check cannot run.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import sys
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path

ADR_DIR = "docs/decisions"
TEMPLATE = f"{ADR_DIR}/_template.md"
OLD_LIST = f"{ADR_DIR}/_old-format.json"
SETTINGS = ".adr.json"
LOCK = ".contracts.lock.json"

# The verdicts must match a JavaScript checker's. Python's \s, \b, \w, \d, "." and
# str.strip() differ from JavaScript's (a Hangul syllable is a \w here), so every
# pattern is re.ASCII and spells out whitespace and "any character".
A = re.ASCII
SPACES = r"\t\n\x0b\x0c\r \xa0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff"
S = f"[{SPACES}]"
NS = f"[^{SPACES}]"
ANY = r"[^\n\r\u2028\u2029]"
TRIMMED = "\t\n\x0b\x0c\r \xa0\u1680\u2028\u2029\u202f\u205f\u3000\ufeff" + "".join(map(chr, range(0x2000, 0x200B)))

HEAD_LABELS = ["문제", "결정"]
CARD_LABELS = ["결정", "이유", "예", "제외", "한계"]
RETIRED_LABELS = {"근거": "이유", "감수": "한계", "기각": "제외"}
DECISIONS_HEADING = "결정"
MAX_CARDS = 7
MAX_TABLE_ROWS = 7
MAX_DISPLAY_WIDTH = 120
MAX_SENTENCES = 2

FENCE_OPEN = re.compile(r"^ {0,3}(`{3,}|~{3,})", A)
HEADING = re.compile(rf"^ {{0,3}}(#{{1,6}}){S}+({ANY}*?)(?:{S}+#+)?{S}*\Z", A)
ROW_START = re.compile(rf"^{S}{{0,3}}\|", A)
DELIMITER_ROW = re.compile(rf"^{S}*\|?{S}*:?-{{3,}}:?{S}*(?:\|{S}*:?-{{3,}}:?{S}*)*\|?{S}*\Z", A)
CELL_BREAK = re.compile(r"(?<!\\)\|", A)
CODE_SPAN = re.compile(r"(`+)(?!`)((?s:.)*?[^`])\1(?!`)", A)

QUESTION_ENDING = re.compile(r"(?:[가까나면은는지]|언제|어디|무엇|누구|얼마|왜|어떻게)\??\Z", A)
CARD_HEADING = re.compile(rf"^D([1-9]\d*)\. ({NS}{ANY}*)\Z", A)
LABELLED = re.compile(rf"^- ([^{SPACES}:]+):(?: ({NS}{ANY}*))?\Z", A)
EMPHASIS = re.compile(r"[*_]|</?(?:b|i|em|strong)\b[^>]*>", A | re.I)
ADR_POINTER = re.compile(rf"(?<![A-Za-z])ADRs?[{SPACES}-]*\d+(?:{S}*,?{S}*D\d+)?|(?<!\d)\d{{4}}{S}+D\d+", A | re.I)
CARD_POINTER = re.compile(r"(?<![A-Za-z0-9-])D\d+(?![A-Za-z0-9])", A)
MARKDOWN_LINK = re.compile(r"!?\[[^\]]*\]\([^)]*\)", A)
LINK_DEFINITION = re.compile(rf"^ {{0,3}}\[[^\]]+\]:{S}*{NS}{ANY}*\Z", A)
AUTOLINK = re.compile(rf"<[a-z][a-z+.-]*:[^>{SPACES}]*>", A | re.I)
STRAY_BULLET = re.compile(rf"^{S}+[-*+] ", A)

PATH_TOKEN = re.compile(rf"[^{SPACES}`'\"(),;|\[\]]+", A)
REPO_ROOTS = {"src", "docs", "__tests__", "scripts", "config", "contracts", "exported", ".github", ".claude", "dist", "deploy"}
FILE_EXTENSIONS = "ts|tsx|mts|cts|json|jsonc|md|yml|yaml|sh|py|mjs|cjs|toml"
BARE_FILE = re.compile(rf"^[\w@.-]+\.(?:{FILE_EXTENSIONS})\Z", A)
SLASH_FILE = re.compile(rf"\.(?:{FILE_EXTENSIONS}|js)\Z", A)

PROSE_LINE = re.compile(rf"^- (문제|결정|이유|예|제외|한계): ({ANY}*)\Z", A)
SENTENCE_BREAK = re.compile(rf"(?:(?<=[.!?])|(?<=[.!?][)\"'”’」』])){S}+", A)
SENTENCE_TAIL = re.compile(rf"(?:[{SPACES}.!?\"'”’」』]|\([^()]*\))+\Z", A)
BANNED_WORDS = [
    (word, re.compile(pattern, A))
    for word, pattern in [
        ("Status", r"(?<![A-Za-z])Status(?![A-Za-z])"),
        ("상태:", r"상태:"),
        ("Updated", r"(?<![A-Za-z])Updated(?![A-Za-z])"),
        ("다시 볼 조건", r"다시 볼 조건"),
        ("Open:", r"(?<![A-Za-z])Open:"),
        ("후속", r"후속"),
        ("TODO", r"(?<![A-Za-z])TODO(?![A-Za-z])"),
        ("아직", r"아직"),
        ("예정", r"예정"),
    ]
]
WIDE_RANGES = [
    (0x1100, 0x115F), (0x2E80, 0x303E), (0x3041, 0x33FF), (0x3400, 0x4DBF), (0x4E00, 0x9FFF), (0xA960, 0xA97F),
    (0xAC00, 0xD7A3), (0xF900, 0xFAFF), (0xFE30, 0xFE6F), (0xFF01, 0xFF60), (0xFFE0, 0xFFE6), (0x1F300, 0x1F64F),
    (0x1F900, 0x1F9FF), (0x20000, 0x3FFFD),
]
ZERO_WIDTH_RANGES = [(0x0300, 0x036F), (0x200B, 0x200F), (0x20D0, 0x20FF), (0xFE00, 0xFE0F)]

POINTERS = [
    re.compile(rf"\bADRs?[{SPACES}#:_-]*\d{{1,4}}\b(?:,?{S}*\(?D\d{{1,2}}\b)?", A | re.I),
    re.compile(rf"\b\d{{4}},?{S}+D\d{{1,2}}\b", A),
    re.compile(rf"\bdecisions?{S}+(?:D\d{{1,2}}|0\d{{3}})\b", A | re.I),
    re.compile(rf"\(D\d{{1,2}}(?:{S}*,{S}*D\d{{1,2}})*\)", A),
    re.compile(rf"^\W*D\d{{1,2}}{S}*[:,]{S}", A),
    re.compile(r"\bdecisions/\d{4}\b[\w.-]*", A),
    re.compile(r"\b\d{4}-[a-z][a-z0-9-]*\.md\b", A),
]


class CheckerCannotRun(Exception):
    pass


@dataclass(frozen=True)
class NameStyle:
    file: re.Pattern[str]
    number: str
    digits: int
    form: str


NAME_STYLES = {
    "NNNN": NameStyle(re.compile(r"(\d{4})(?:-[a-z0-9]+)+\.md", A), "NNNN", 4,
                      "NNNN-<slug>.md with four digits and lowercase words"),
    "adr-NNN": NameStyle(re.compile(r"adr-(\d{3})(?:-[a-z0-9]+)+\.md", A), "NNN", 3,
                         "adr-NNN-<slug>.md with three digits and lowercase words"),
}


@dataclass
class Line:
    number: int
    text: str
    kind: str


@dataclass(frozen=True)
class Heading:
    level: int
    text: str
    line: int


@dataclass(frozen=True)
class Table:
    header: str
    rows: list[list[str]]
    line: int


@dataclass(frozen=True)
class Doc:
    has_frontmatter: bool
    lines: list[Line]
    headings: list[Heading]
    tables: list[Table]


@dataclass(frozen=True)
class Card:
    id: int
    title: str
    line: int
    end: int


Report = Callable[[int, str, str], None]


def trim(text: str) -> str:
    return text.strip(TRIMMED)


def show(value: str) -> str:
    return json.dumps(value, ensure_ascii=False)


def without_code(text: str) -> str:
    return CODE_SPAN.sub(" ", text)


def _row_cells(line: str) -> list[str]:
    inner = re.sub(r"(?<!\\)\|\Z", "", re.sub(r"^\|", "", trim(line)))
    return [trim(cell) for cell in CELL_BREAK.split(inner)]


def parse_doc(text: str) -> Doc:
    raw = (text[:-1] if text.endswith("\n") else text).split("\n")
    lines: list[Line] = []
    headings: list[Heading] = []
    has_frontmatter = False
    start = 0
    if raw[0] == "---" and "---" in raw[1:]:
        end = raw.index("---", 1)
        has_frontmatter = True
        lines.extend(Line(i + 1, raw[i], "frontmatter") for i in range(end + 1))
        start = end + 1
    fence = None
    in_comment = False
    for i in range(start, len(raw)):
        line = Line(i + 1, raw[i], "prose")
        lines.append(line)
        if fence:
            line.kind = "fence"
            if re.match(rf"^ {{0,3}}{fence[0]}{{{len(fence)},}}{S}*\Z", line.text, A):
                fence = None
            continue
        if in_comment or line.text.lstrip(TRIMMED).startswith("<!--"):
            line.kind = "comment"
            in_comment = line.text.find("-->", 0 if in_comment else line.text.find("<!--") + 4) < 0
            continue
        opened = FENCE_OPEN.match(line.text)
        if opened:
            line.kind = "fence"
            fence = opened[1]
            continue
        heading = HEADING.match(line.text)
        if heading:
            headings.append(Heading(len(heading[1]), heading[2], line.number))

    def is_row(index: int) -> bool:
        return 0 <= index < len(lines) and lines[index].kind == "prose" and ROW_START.match(lines[index].text) is not None

    tables: list[Table] = []
    i = 0
    while i < len(lines):
        if is_row(i) and is_row(i + 1) and DELIMITER_ROW.match(lines[i + 1].text) and not is_row(i - 1):
            j = i + 2
            while is_row(j):
                j += 1
            rows = [_row_cells(lines[k].text) for k in range(i + 2, j)]
            tables.append(Table(" | ".join(_row_cells(lines[i].text)), rows, lines[i].number))
            i = j
        else:
            i += 1
    return Doc(has_frontmatter, lines, headings, tables)


def repo_paths_in(line: str) -> list[str]:
    found = []
    for token in PATH_TOKEN.findall(line):
        token = re.sub(r"[.:!?]+\Z", "", token)
        if "://" in token or token.startswith(("/", "@")):
            continue
        segments = [s for s in token.split("/") if s not in ("", ".", "..")]
        if not segments:
            continue
        if len(segments) == 1:
            if "/" not in token and BARE_FILE.match(token):
                found.append(token)
        elif segments[0] in REPO_ROOTS or SLASH_FILE.search(segments[-1]):
            found.append(token)
    return found


def _follows_fence(doc: Doc, line: Line) -> bool:
    return line.number >= 2 and doc.lines[line.number - 2].kind == "fence"


def _check_title(doc: Doc, file: str, template: bool, style: NameStyle, report: Report) -> int | None:
    base = file.rsplit("/", 1)[-1]
    if template:
        number = "NNNN" if base == "_template.md" else None
    else:
        matched = style.file.fullmatch(base)
        number = matched[1] if matched else None
    if number is None:
        expected = "_template.md" if template else style.form
        report(1, f"the file name {show(base)} does not follow the ADR file name", f"rename it to {expected}")
    titles = [h for h in doc.headings if h.level == 1]
    if not titles:
        report(1, "no H1 title", f"start the file with `# {style.number}. <decision as a title>`")
        return None
    first = titles[0]
    for extra in titles[1:]:
        report(extra.line, f"a second H1 {show(extra.text)}", "keep one H1, the title")
    content = next((ln for ln in doc.lines if ln.kind != "frontmatter" and trim(ln.text)), None)
    if content is not None and content.number != first.line:
        report(content.number, "the title is not the first line", f"put `# {style.number}. <title>` first, with nothing above it")
    parsed = re.match(rf"^(\d{{{style.digits}}}|NNNN)\. ({NS}{ANY}*)\Z", first.text, A)
    if parsed is None:
        report(first.line, f'the title {show(first.text)} lacks the form "{style.number}. <title>"',
               f"write `# {style.number}. <decision as a title>`")
    elif number is not None and parsed[1] != number:
        report(first.line, f"the title number {parsed[1]} differs from the file name number {number}",
               f"write the title as `# {number}. …` or rename the file")
    return first.line


def _check_headings(doc: Doc, report: Report) -> tuple[int | None, list[Card]]:
    decisions = None
    cards: list[Card] = []
    for index, heading in enumerate(doc.headings):
        if heading.level == 1:
            continue
        following = doc.headings[index + 1].line if index + 1 < len(doc.headings) else len(doc.lines) + 1
        if heading.level == 2:
            if heading.text != DECISIONS_HEADING:
                report(heading.line, f"the H2 {show(heading.text)} is not allowed",
                       "the only H2 is `## 결정`; move its content into the head or a card")
            elif decisions is not None:
                report(heading.line, "a second `## 결정`", f"delete it; the first is on line {decisions}")
            else:
                decisions = heading.line
            continue
        card = CARD_HEADING.match(heading.text) if heading.level == 3 else None
        if card is None:
            shown = f"{'#' * heading.level} {heading.text}"
            report(heading.line, f"the heading {show(shown)} is not a card",
                   "write a card as `### D<n>. <title>`, and use no heading deeper than H3")
            continue
        cards.append(Card(int(card[1]), card[2], heading.line, following - 1))
        if heading.line >= len(doc.lines) or trim(doc.lines[heading.line].text):
            shown = f"### {heading.text}"
            report(heading.line, f"no blank line after {show(shown)}", "add an empty line under the card heading")
    if decisions is None:
        report(len(doc.lines) or 1, "no `## 결정` heading", "add `## 결정` above the first card")
    else:
        for card in cards:
            if card.line < decisions:
                report(card.line, f"D{card.id} sits above `## 결정`", f"move the card below the `## 결정` on line {decisions}")
    return decisions, cards


def _check_gap(doc: Doc, decisions: int | None, cards: list[Card], report: Report) -> None:
    if decisions is None:
        return
    first_card = min([c.line for c in cards if c.line > decisions] + [len(doc.lines) + 1])
    for line in doc.lines:
        if line.kind == "prose" and decisions < line.number < first_card and trim(line.text):
            report(line.number, f"text between `## 결정` and the first card: {show(trim(line.text))}", "move it into a card or delete it")


def _check_links_and_paths(doc: Doc, report: Report) -> None:
    for line in doc.lines:
        if line.kind != "prose":
            continue
        prose = without_code(line.text)
        link = MARKDOWN_LINK.search(prose) or LINK_DEFINITION.match(prose) or AUTOLINK.search(prose)
        if link:
            report(line.number, f"the markdown link {show(trim(link[0]))}", "write what the reader needs from it as plain text, with no link")
        unwrapped = CODE_SPAN.sub(lambda span: re.sub(r"^`+|`+\Z", " ", span[0]), line.text)
        for token in repo_paths_in(unwrapped):
            report(line.number, f"the repository path {show(token)}", "name what it holds (the module, class or constant) instead of where it lives")


def _check_emphasis(doc: Doc, report: Report) -> None:
    for line in doc.lines:
        if line.kind != "prose":
            continue
        mark = EMPHASIS.search(without_code(line.text))
        if mark:
            report(line.number, f"{show(mark[0])} outside a code span marks bold or italic",
                   "delete the mark; put a name that holds `*` or `_` in backticks")


def _check_head(doc: Doc, title_line: int, first_section: int, report: Report) -> None:
    lines = [ln for ln in doc.lines if title_line < ln.number < first_section]
    labels: list[str] = []
    last_bullet = title_line
    for line in lines:
        if line.kind != "prose" or not trim(line.text):
            continue
        matched = LABELLED.match(line.text)
        label, text = matched.groups() if matched else (None, None)
        if label not in HEAD_LABELS:
            report(line.number, f"the head line {show(trim(line.text))} is not a 문제 or 결정 line",
                   "keep the head to `- 문제: …` and `- 결정: …`, one line each, then an optional flow in one code block; move the rest into a card")
            continue
        if text is None:
            report(line.number, f"`- {label}:` has no text", "write the text after the colon and one space, on the same line")
        labels.append(label)
        last_bullet = line.number
    if labels != HEAD_LABELS:
        report(title_line, f"the head holds {', '.join(labels) or 'no label'}, expected 문제, 결정",
               "write `- 문제: …` and then `- 결정: …` under the title, each once")
    blocks = [ln for ln in lines if ln.kind == "fence" and not _follows_fence(doc, ln)]
    for block in blocks[1:]:
        report(block.number, "a second code block in the head", "keep one flow; move the rest into a card or delete it")
    if blocks and blocks[0].number < last_bullet:
        report(blocks[0].number, "the flow sits above a head line", "move the code block below `- 결정: …`")


def _stray_line(text: str) -> tuple[str, str]:
    matched = LABELLED.match(text)
    labels = ", ".join(CARD_LABELS)
    if matched:
        label = matched[1]
        now = RETIRED_LABELS.get(label)
        fix = f"use only {labels}" if now is None else f"write {now} instead; the labels are {labels}"
        return f"the card label {label} is not allowed", fix
    shown = show(trim(text))
    if STRAY_BULLET.match(text):
        return f"the sub-bullet {shown}", "write it as its own labelled line, or put the cases in a table"
    return f"the card line {shown} is not a labelled line", f"start it with one of {labels} as `- 결정: …`, or put the cases in a table"


def _check_card(doc: Doc, card: Card, report: Report) -> None:
    tables = [t for t in doc.tables if card.line < t.line <= card.end]
    columns = {column for t in tables for column in t.header.split(" | ")}
    seen: list[str] = []
    opening = None
    for line in doc.lines[card.line:card.end]:
        if line.kind == "comment" or not trim(line.text):
            continue
        if any(t.line <= line.number <= t.line + len(t.rows) + 1 for t in tables):
            opening = opening or "table"
            continue
        if line.kind == "fence":
            if not _follows_fence(doc, line):
                report(line.number, "a code block in a card", "keep a card to labelled lines and tables; the one flow belongs under the head")
            continue
        matched = LABELLED.match(line.text)
        label, text = matched.groups() if matched else (None, None)
        if label not in CARD_LABELS:
            report(line.number, *_stray_line(line.text))
            continue
        if text is None:
            report(line.number, f"`- {label}:` has no text", "write the text after the colon and one space, on the same line")
        later = next((name for name in seen if CARD_LABELS.index(name) > CARD_LABELS.index(label)), None)
        if later is not None:
            report(line.number, f"{label} comes after {later}", f"order the lines of a card {', '.join(CARD_LABELS)}")
        if label in seen:
            report(line.number, f"a second `- {label}:` in one card",
                   "split the question into two cards, or cut the detail; do not join the two lines into one")
        opening = opening or label
        seen.append(label)
    for table in tables:
        if len(table.rows) > MAX_TABLE_ROWS:
            report(table.line, f"a table with {len(table.rows)} rows, over {MAX_TABLE_ROWS}",
                   "keep the cases that need a different answer and cut the rest; a list of values belongs in the code, and the ADR keeps the principle behind it")
    if "결정" not in seen and opening != "table":
        report(card.line, f"D{card.id} does not open with its answer",
               "write `- 결정: …` as the first line, or open the card with a table that answers the question")
    if "이유" not in seen and "제외" not in seen and "이유" not in columns:
        report(card.line, f"D{card.id} gives no reason",
               "add `- 이유: …`, a table column 이유, or a `- 제외: …` line that says why the other option lost")
    if "예" not in seen and not tables:
        report(card.line, f"D{card.id} gives no example", "add `- 예: …` with one concrete case, or a table of the cases")


def format_violations(text: str, file: str, *, template: bool = False, style: str = "NNNN") -> list[str]:
    """The card format: what the file holds and in which order."""
    names = NAME_STYLES[style]
    found: list[tuple[int, str]] = []

    def report(line: int, problem: str, fix: str) -> None:
        found.append((line, f"{file}:{line}: {problem}. Fix: {fix}"))

    doc = parse_doc(text)
    if doc.has_frontmatter:
        report(1, "the file has frontmatter", "delete the --- block; an ADR carries no frontmatter")
    title_line = _check_title(doc, file, template, names, report)
    decisions, cards = _check_headings(doc, report)
    _check_gap(doc, decisions, cards, report)
    _check_links_and_paths(doc, report)
    _check_emphasis(doc, report)
    if title_line is not None:
        first_section = next((h.line for h in doc.headings if h.level > 1), len(doc.lines) + 1)
        _check_head(doc, title_line, first_section, report)
    wrong = next((i for i, card in enumerate(cards) if card.id != i + 1), None)
    if wrong is not None:
        report(cards[wrong].line, f"card {wrong + 1} is numbered D{cards[wrong].id}", "number the cards D1, D2, D3 in their order, with no gap")
    titles = {card.line: card.title for card in cards}
    for line in doc.lines:
        if line.number == title_line:
            continue
        words = titles.get(line.number, line.text)
        pointer = ADR_POINTER.search(words) or CARD_POINTER.search(without_code(words) if line.kind == "prose" else words)
        if pointer:
            report(line.number, f"the pointer {show(pointer[0])} to a decision", "state the fact itself here; an ADR names no other ADR and no card number")
    if len(cards) > MAX_CARDS:
        report(cards[MAX_CARDS].line, f"{len(cards)} cards, over {MAX_CARDS}", "merge the cards that answer one question, and cut what the code shows")
    for card in cards:
        if not template and not QUESTION_ENDING.search(trim(without_code(card.title))):
            report(card.line, f"the heading {show(card.title)} is not a question",
                   "write the question a reader would ask, such as `누가 판단하나`; the first line of the card answers it")
        _check_card(doc, card, report)
    return [message for _, message in sorted(found, key=lambda f: f[0])]


def display_width(text: str) -> int:
    width = 0
    for char in text:
        code = ord(char)
        if any(low <= code <= high for low, high in ZERO_WIDTH_RANGES):
            continue
        width += 2 if any(low <= code <= high for low, high in WIDE_RANGES) else 1
    return width


def _mask_code(text: str) -> str:
    return CODE_SPAN.sub("\0", text)


def banned_words(line: str) -> list[str]:
    masked = _mask_code(line)
    return [word for word, pattern in BANNED_WORDS if pattern.search(masked)]


def sentences_of(text: str) -> list[str]:
    return [s for s in SENTENCE_BREAK.split(trim(_mask_code(text))) if s]


def ends_in_da(sentence: str) -> bool:
    return SENTENCE_TAIL.sub("", _mask_code(sentence), count=1).endswith("다")


def korean_violations(text: str, file: str) -> list[str]:
    """The prose rules, line by line."""
    found: list[str] = []
    for line in parse_doc(text).lines:
        if line.kind != "prose" or not trim(line.text):
            continue

        def report(problem: str, fix: str) -> None:
            found.append(f"{file}:{line.number}: {problem}. Fix: {fix}")

        labelled = PROSE_LINE.match(line.text)
        label, body = labelled.groups() if labelled else (None, None)
        parts = CELL_BREAK.split(line.text) if line.text.startswith("|") else [line.text if body is None else body]
        most = max(len(sentences_of(part)) for part in parts)
        if most > MAX_SENTENCES:
            report(f"{most} sentences in one line", f"keep a line or a cell to {MAX_SENTENCES} sentences; cut one, or give it its own line")
        if body is not None:
            sentences = sentences_of(body)
            if not all(ends_in_da(s) for s in (sentences[-1:] if label == "제외" else sentences)):
                report(f"{label} holds a sentence that does not end in ~다",
                       "write full sentences that end in ~다; only the option that opens 제외 may be a phrase")
        width = display_width(line.text)
        if width > MAX_DISPLAY_WIDTH:
            report(f"the line is {width} wide, over {MAX_DISPLAY_WIDTH}; Hangul counts 2", "shorten it, or split it into two lines")
        for word in banned_words(line.text):
            report(f"the banned word {show(word)} outside a code span", "delete it, or put the term in backticks when it names code")
    return found


def record_violations(text: str, file: str, style: str = "NNNN") -> list[str]:
    return format_violations(text, file, style=style) + korean_violations(text, file)


def pointer_violations(file: str, text: str) -> list[str]:
    found = []
    for number, line in enumerate(re.split(r"\r?\n", text), 1):
        for pattern in POINTERS:
            matched = pattern.search(line)
            if matched:
                found.append(f'{file}:{number}: "{trim(matched[0])}" points at a decision; state the fact itself')
                break
    return found


def _git(root: Path, *args: str) -> str | None:
    done = subprocess.run(["git", "-C", str(root), *args], capture_output=True)
    return done.stdout.decode("utf-8", "replace") if done.returncode == 0 else None


def _read(path: Path) -> str:
    return path.read_bytes().decode("utf-8", "replace")


def _json_file(path: Path) -> object:
    try:
        return json.loads(_read(path))
    except json.JSONDecodeError as error:
        raise CheckerCannotRun(f"{path.name} is not valid JSON: {error}") from error


def repo_files(root: Path) -> list[str]:
    listed = _git(root, "ls-files", "-z", "--cached", "--others", "--exclude-standard")
    if listed is None:
        raise CheckerCannotRun(f"{root} is not a git checkout")
    return sorted({rel for rel in listed.split("\0") if rel and (root / rel).is_file()})


def _glob(pattern: str) -> re.Pattern[str]:
    regex = re.escape(pattern).replace(r"\*\*/", "(?:.*/)?").replace(r"\*\*", ".*").replace(r"\*", "[^/]*")
    return re.compile(regex)


@dataclass(frozen=True)
class Settings:
    style: str
    leave_out: list[re.Pattern[str]]

    def leaves_out(self, rel: str) -> bool:
        return any(pattern.fullmatch(rel) for pattern in self.leave_out)


def load_settings(root: Path) -> Settings:
    path = root / SETTINGS
    value = _json_file(path) if path.is_file() else {}
    if not isinstance(value, dict):
        raise CheckerCannotRun(f"{SETTINGS} must hold a JSON object")
    unknown = sorted(k for k in value if k not in ("recordNames", "leaveOut") and not k.startswith("_"))
    if unknown:
        raise CheckerCannotRun(f"{SETTINGS} has unknown keys {unknown}; it takes recordNames and leaveOut")
    style = value.get("recordNames", "NNNN")
    if not isinstance(style, str) or style not in NAME_STYLES:
        raise CheckerCannotRun(f"{SETTINGS}: recordNames is one of {sorted(NAME_STYLES)}, not {style!r}")
    leave_out = value.get("leaveOut", [])
    if not isinstance(leave_out, list) or not all(isinstance(p, str) for p in leave_out):
        raise CheckerCannotRun(f"{SETTINGS}: leaveOut is a list of globs")
    return Settings(style, [_glob(p) for p in leave_out])


def _old_list(text: str) -> list[str]:
    try:
        value = json.loads(text)
    except json.JSONDecodeError as error:
        raise CheckerCannotRun(f"{OLD_LIST} is not valid JSON: {error}") from error
    if not isinstance(value, list) or not all(isinstance(v, str) for v in value):
        raise CheckerCannotRun(f"{OLD_LIST} must be a JSON array of file paths")
    return value


def base_commit(root: Path, named: str | None) -> str | None:
    pull_request = os.environ.get("GITHUB_BASE_REF")
    wanted = named or (f"origin/{pull_request}" if pull_request else None)
    for ref in [wanted] if wanted else ["origin/dev", "origin/main"]:
        commit = _git(root, "merge-base", "HEAD", ref)
        if commit:
            return commit.strip()
    if wanted or os.environ.get("CI"):
        raise CheckerCannotRun(
            f"{wanted or 'origin/dev or origin/main'} is not in this checkout, so {OLD_LIST} cannot be "
            "compared with it: fetch it (actions/checkout with fetch-depth: 0)"
        )
    return None


def _grown(root: Path, entries: list[str], style: str, base: str) -> list[str]:
    before = _git(root, "show", f"{base}:./{OLD_LIST}")
    if before is not None:
        allowed = set(_old_list(before))
        return [entry for entry in entries if entry not in allowed]
    # No list on the base: a first list may hold only files that already broke the format there.
    grown = []
    for entry in entries:
        text = _git(root, "show", f"{base}:./{entry}")
        if text is None or not record_violations(text, entry, style):
            grown.append(entry)
    return grown


def check_records(root: Path, settings: Settings, files: list[str], base: str | None, notes: list[str]) -> list[str]:
    inside = [rel for rel in files if rel.startswith(f"{ADR_DIR}/")]
    if not inside:
        return [f"{ADR_DIR}/: no {ADR_DIR}/ here. Fix: point --root at the top of the repository"]
    found: list[str] = []
    if TEMPLATE in inside:
        found += format_violations(_read(root / TEMPLATE), TEMPLATE, template=True, style=settings.style)
    else:
        found.append(f"{ADR_DIR}/: no _template.md. Fix: pull it with sync_contracts.py")

    name = NAME_STYLES[settings.style].file
    records = [
        rel for rel in inside
        if rel.endswith(".md") and rel != TEMPLATE and (name.fullmatch(rel.rsplit("/", 1)[-1]) or not settings.leaves_out(rel))
    ]
    listed = _old_list(_read(root / OLD_LIST)) if (root / OLD_LIST).is_file() else []
    if listed != sorted(set(listed)):
        found.append(f"{OLD_LIST}: the list is not sorted and free of duplicates. Fix: sort it and drop the repeats")

    broken = {rel: record_violations(_read(root / rel), rel, settings.style) for rel in records}
    for rel in records:
        if rel not in listed:
            found += broken[rel]
    for entry in sorted(set(listed)):
        if entry not in broken:
            found.append(f"{OLD_LIST}: {entry} is not a record here. Fix: delete its line")
        elif not broken[entry]:
            found.append(f"{OLD_LIST}: {entry} follows the format now. Fix: delete its line; the list only shrinks")

    old = sorted(entry for entry in set(listed) if entry in broken)
    if old:
        commit = base_commit(root, base)
        if commit is None:
            notes.append(f"the growth of {OLD_LIST} is not checked: no origin/dev or origin/main here (pass --base)")
        else:
            found += [
                f"{OLD_LIST}: {entry} is new on the list. Fix: write it in the card format and delete its line; the list only shrinks"
                for entry in _grown(root, old, settings.style, commit)
            ]
    return found


def vendored_copies(root: Path) -> set[str]:
    path = root / LOCK
    if not path.is_file():
        return set()
    broken = CheckerCannotRun(f"{LOCK} is not a lock file; rewrite it with sync_contracts.py pull")
    try:
        entries = _json_file(path)["contracts"].values()
        vendored = {entry["path"] for entry in entries if entry.get("sha256") is not None}
    except (AttributeError, KeyError, TypeError) as error:
        raise broken from error
    if not all(isinstance(rel, str) for rel in vendored):
        raise broken
    return vendored


def check_pointers(root: Path, settings: Settings, files: list[str]) -> list[str]:
    vendored = vendored_copies(root)
    found: list[str] = []
    for rel in files:
        if rel.startswith(f"{ADR_DIR}/") or rel in vendored or settings.leaves_out(rel):
            continue
        text = _read(root / rel)
        if "\0" not in text:
            found += pointer_violations(rel, text)
    return found


def run(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="lint_adr.py", description="Check the decision records of a repository.")
    parser.add_argument("--root", default=".", help="the repository to check (default: .)")
    parser.add_argument("--only", choices=["records", "pointers"], help="run one of the two checks")
    parser.add_argument("--base", help="the ref the old list may not grow against")
    args = parser.parse_args(argv)

    notes: list[str] = []
    try:
        root = Path(args.root).resolve()
        if not root.is_dir():
            raise CheckerCannotRun(f"{root} is not a directory")
        settings = load_settings(root)
        files = repo_files(root)
        checks = {
            "records": lambda: check_records(root, settings, files, args.base, notes),
            "pointers": lambda: check_pointers(root, settings, files),
        }
        results = {name: check() for name, check in checks.items() if args.only in (None, name)}
    except (CheckerCannotRun, OSError) as error:
        print(f"ERROR: {error}", file=sys.stderr)
        return 2

    for name, found in results.items():
        print(f"{'FAIL' if found else 'OK'}  {name}")
        for message in found:
            print(f"  {message}")
    for note in notes:
        print(f"note: {note}")
    total = sum(map(len, results.values()))
    if total:
        print(f"{total} finding(s)")
    return 1 if total else 0


if __name__ == "__main__":
    sys.exit(run())
