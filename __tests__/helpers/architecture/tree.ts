import { execFileSync } from "child_process";
import fs from "fs";
import path from "path";
import { ROOT } from "./ratchet";

const listed = new Map<string, readonly string[]>();

export function filesUnder(dir: string): string[] {
  let cached = listed.get(dir);
  if (cached === undefined) {
    const out = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", dir], {
      cwd: ROOT,
      encoding: "utf8",
    });
    cached = [...new Set(out.split("\0").filter(Boolean))]
      .filter((rel) => fs.existsSync(path.join(ROOT, rel)))
      .sort();
    listed.set(dir, cached);
  }
  return [...cached];
}

export function dirsUnder(dir: string): string[] {
  const dirs = new Set<string>();
  for (const file of filesUnder(dir)) {
    for (let d = path.posix.dirname(file); d.startsWith(`${dir}/`); d = path.posix.dirname(d)) {
      dirs.add(d);
    }
  }
  return [...dirs].sort();
}

export function readSource(rel: string): string {
  return fs.readFileSync(path.join(ROOT, rel), "utf8");
}

export function isNonSpecSource(file: string): boolean {
  return file.startsWith("src/") && file.endsWith(".ts") && !file.endsWith(".spec.ts");
}

export function isGeneratedSource(file: string): boolean {
  return file.endsWith(".generated.ts");
}

export function sourceFiles(): string[] {
  return filesUnder("src").filter(isNonSpecSource);
}
