import ts from "typescript";
import { readSource } from "./tree";

export interface SourceComment {
  line: number;
  raw: string;
}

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
    .map((range) => ({
      line: sourceFile.getLineAndCharacterOfPosition(range.pos).line + 1,
      raw: source.slice(range.pos, range.end),
    }));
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
