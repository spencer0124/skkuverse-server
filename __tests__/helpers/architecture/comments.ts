import ts from "typescript";
import { readSource } from "./tree";

export interface SourceComment {
  line: number;
  endLine: number;
  kind: "line" | "block";
  ownLine: boolean;
  raw: string;
}

export interface CommentBlock {
  line: number;
  text: string[];
}

const ESLINT_DIRECTIVE = /^eslint-(?:disable|enable)/;

export function commentsOf(file: string, source: string): SourceComment[] {
  const sourceFile = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  const ranges = new Map<number, ts.CommentRange>();
  const collect = (list: readonly ts.CommentRange[] | undefined): void => {
    for (const range of list ?? []) ranges.set(range.pos, range);
  };
  const visit = (node: ts.Node): void => {
    collect(ts.getLeadingCommentRanges(source, node.getFullStart()));
    collect(ts.getTrailingCommentRanges(source, node.getEnd()));
    for (const child of node.getChildren(sourceFile)) visit(child);
  };
  visit(sourceFile);
  return [...ranges.values()]
    .sort((a, b) => a.pos - b.pos)
    .map((range) => {
      const start = sourceFile.getLineAndCharacterOfPosition(range.pos);
      const lineStart = sourceFile.getPositionOfLineAndCharacter(start.line, 0);
      return {
        line: start.line + 1,
        endLine: sourceFile.getLineAndCharacterOfPosition(range.end).line + 1,
        kind: range.kind === ts.SyntaxKind.SingleLineCommentTrivia ? "line" : "block",
        ownLine: source.slice(lineStart, range.pos).trim() === "",
        raw: source.slice(range.pos, range.end),
      };
    });
}

export function commentLines(comment: SourceComment): string[] {
  return comment.raw
    .split("\n")
    .map((line) =>
      line
        .replace(/^\s*(?:\/\/+|\/\*+|\*+(?!\/))/, "")
        .replace(/\*+\/\s*$/, "")
        .trim(),
    );
}

export function commentBlocks(comments: readonly SourceComment[]): CommentBlock[] {
  const blocks: CommentBlock[] = [];
  let previous: SourceComment | undefined;
  for (const comment of comments) {
    const text = commentLines(comment).filter((line) => line !== "" && !ESLINT_DIRECTIVE.test(line));
    const continues =
      previous !== undefined &&
      comment.kind === "line" &&
      previous.kind === "line" &&
      comment.ownLine &&
      previous.ownLine &&
      comment.line === previous.endLine + 1;
    const last = blocks.at(-1);
    if (continues && last) {
      last.text.push(...text);
    } else {
      blocks.push({ line: comment.line, text });
    }
    previous = comment;
  }
  return blocks.filter((block) => block.text.length > 0);
}

export function numberedKeys(file: string, labels: readonly string[]): string[] {
  const seen = new Map<string, number>();
  return labels.map((label) => {
    const n = (seen.get(label) ?? 0) + 1;
    seen.set(label, n);
    return `${file}: ${label}${n > 1 ? ` #${n}` : ""}`;
  });
}

export function vendoredSources(): Set<string> {
  const lock = JSON.parse(readSource(".contracts.lock.json")) as { contracts: Record<string, { path: string }> };
  return new Set(Object.values(lock.contracts).map((c) => c.path));
}
