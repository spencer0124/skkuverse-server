import { execFileSync } from "node:child_process";
import path from "node:path";
import type { DatabaseSetting, Target } from "./kinds/kind";
import type { Rules } from "./output/answer";

/** What `cli/launch.ts` hands to the code it starts, which may be an older or newer release: only add optional fields. */
export interface Launch {
  argv: string[];
  /** The folder of the checkout whose `bin/skkuverse-server` was started: its `.env` and `.data/`. */
  checkout: string;
  /** The release whose code runs; null for the checkout's own. */
  release: { tag: string; commit: string } | null;
}

export interface Session extends Launch {
  target: Target;
  env: Readonly<Record<string, string | undefined>>;
  now: Date;
}

const DEVELOPMENT_FLAG = "--dev";

export const targetOf = (argv: readonly string[]): Target => (argv.includes(DEVELOPMENT_FLAG) ? "development" : "production");

const RELEASE_MINUTE = /(\d{4}-\d{2}-\d{2})T(\d{2})(\d{2})$/;

export function rulesOf({ release }: Pick<Launch, "release">): Rules {
  const [, day, hour, minute] = RELEASE_MINUTE.exec(release?.tag ?? "") ?? [];
  return { release: release?.tag ?? null, releasedAt: day === undefined ? null : `${day} ${hour}:${minute} KST` };
}

export function databaseName({ env, target }: Pick<Session, "env" | "target">, setting: DatabaseSetting): string | null {
  const base = env[setting];
  if (!base) return null;
  return target === "development" ? `${base}_dev` : base;
}

/** The command as the caller can run it from where it is. */
export function commandLine({ checkout, target }: Pick<Session, "checkout" | "target">, ...words: string[]): string {
  const relative = path.relative(process.cwd(), path.join(checkout, "bin", "skkuverse-server"));
  const program = relative.startsWith("..") ? path.join(checkout, "bin", "skkuverse-server") : relative;
  return [program, ...words.map(quoted), ...(target === "development" ? [DEVELOPMENT_FLAG] : [])].join(" ");
}

const quoted = (word: string): string => (/^[\w./@:+=-]+$/.test(word) ? word : `"${word.replace(/(["\\$`])/g, "\\$1")}"`);

export function gitOutput(checkout: string, ...args: string[]): string {
  try {
    return execFileSync("git", args, { cwd: checkout, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return "";
  }
}
