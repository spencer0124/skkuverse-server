import { execFileSync } from "node:child_process";
import path from "node:path";
import type { Interruption } from "./interruption";
import type { DatabaseSetting, Target } from "./kinds/kind";
import type { Rules } from "./output/answer";

export interface Launch {
  argv: string[];
  checkout: string;
  release: { tag: string; commit: string } | null;
}

export interface Session extends Launch {
  target: Target;
  env: Readonly<Record<string, string | undefined>>;
  overriddenByShell?: readonly string[];
  now: Date;
  interruption?: Interruption;
}

const DEVELOPMENT_FLAG = "--dev";

export const FLAGS_WITH_VALUE: readonly string[] = ["--confirm", "--note"];

/** The flags of a command line as the command itself reads them: what follows `--note` is the note, whatever it says, and after `--` nothing is a flag. */
export function flagsIn(argv: readonly string[]): ReadonlySet<string> {
  const end = argv.indexOf("--");
  const words = end === -1 ? argv : argv.slice(0, end);
  return new Set(words.filter((word, i) => word.startsWith("-") && !FLAGS_WITH_VALUE.includes(words[i - 1] ?? "")));
}

export const targetOf = (argv: readonly string[]): Target => (flagsIn(argv).has(DEVELOPMENT_FLAG) ? "development" : "production");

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

export function commandLine({ checkout, target }: Pick<Session, "checkout" | "target">, ...words: string[]): string {
  return [path.join(checkout, "bin", "skkuverse-server"), ...words, ...(target === "development" ? [DEVELOPMENT_FLAG] : [])].map(quoted).join(" ");
}

export const quoted = (word: string): string => (/^[\w./@:+=-]+$/.test(word) ? word : `"${word.replace(/(["\\$`])/g, "\\$1")}"`);

/** Git hands these to what a hook starts, and they make it work on another repository or by another configuration. */
export const withoutGitVariables = (env: NodeJS.ProcessEnv): NodeJS.ProcessEnv => Object.fromEntries(Object.entries(env).filter(([name]) => !name.startsWith("GIT_")));

export function gitOutput(checkout: string, ...args: string[]): string {
  try {
    return execFileSync("git", args, { cwd: checkout, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], env: withoutGitVariables(process.env) }).trim();
  } catch {
    return "";
  }
}
