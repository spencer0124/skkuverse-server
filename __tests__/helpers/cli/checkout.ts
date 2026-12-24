import { execFile, execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const REPO = path.join(__dirname, "../../..");
const CODE = ["bin", "cli", "src", "package.json", "tsconfig.json", ".gitignore"];
const RUN_TIMEOUT_MS = 60_000;

export const DATABASES = {
  MONGO_CONTENT_DB_NAME: "content",
  MONGO_DB_NAME_BUS_CAMPUS: "bus_campus",
  MONGO_BUILDING_DB_NAME: "buildings",
  MONGO_EVENTMAP_DB_NAME: "eventmap",
} as const;

export const RELEASE_TAG = "server/prod/2026-12-25T0900";

export interface Ran {
  code: number;
  out: string;
  err: string;
}

/** The words of the last `next` line, as a caller would paste them. */
export function next({ out, err }: Ran): string[] {
  const line = (out + err).split("\n").filter((each) => each.startsWith("next  ")).at(-1) ?? "";
  return [...line.replace("next  ", "").matchAll(/"((?:[^"\\]|\\.)*)"|(\S+)/g)].map((match) => match[1] ?? match[2] ?? "").slice(1);
}

export const confirming = (preview: Ran, note = "why it changed"): string[] => next(preview).map((word) => (word === "<why>" ? note : word));

export interface Checkout {
  dir: string;
  run(args: string[], env?: Record<string, string>): Promise<Ran>;
  /** Tags what the folder holds now, or a commit, as a release on the remote. Returns the commit. */
  release(tag: string, commit?: string): string;
  withdraw(tag: string): void;
  git(...args: string[]): string;
  file(relativePath: string): string;
  remove(): void;
}

/** What the outside answers, by URL: a picture by default on the media host, nothing anywhere else. */
export type Outside = Record<string, { status?: number; type?: string; body?: unknown }>;

function fetchStub(outside: Outside): string {
  const source = `
    const outside = ${JSON.stringify(outside)};
    globalThis.fetch = async (input) => {
      const url = String(input);
      const known = outside[url] ?? (url.startsWith("https://media.skkuverse.com/") ? { type: "image/jpeg" } : undefined);
      if (known === undefined) throw new TypeError("fetch failed");
      return new Response(known.body === undefined ? null : JSON.stringify(known.body), { status: known.status ?? 200, headers: { "content-type": known.type ?? "application/json" } });
    };`;
  return `data:text/javascript,${encodeURIComponent(source)}`;
}

/** A checkout of this code of its own, whose git remote is a folder beside it. */
export function makeCheckout(outside: Outside = {}): Checkout {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "data-cli-"));
  const [dir, remote] = [path.join(home, "checkout"), path.join(home, "remote.git")];
  const isCode = (source: string): boolean => !source.endsWith(".spec.ts") && path.basename(source) !== "private";
  fs.mkdirSync(dir);
  for (const each of CODE) fs.cpSync(path.join(REPO, each), path.join(dir, each), { recursive: true, filter: isCode });
  fs.symlinkSync(fs.realpathSync(nodeModules()), path.join(dir, "node_modules"));

  const gitIn = (folder: string, args: string[]): string => execFileSync("git", ["-C", folder, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  const git = (...args: string[]): string => gitIn(dir, args);
  const commitAll = (): string => {
    git("add", "bin", "cli", "src", "package.json", "tsconfig.json", ".gitignore");
    const commit = git("commit-tree", git("write-tree"), "-m", "release");
    git("update-ref", "HEAD", commit);
    return commit;
  };
  execFileSync("git", ["init", "--quiet", "--bare", remote]);
  git("init", "--quiet", "--initial-branch=work");
  git("config", "user.email", "agent@example.com");
  git("config", "user.name", "Agent");
  git("remote", "add", "origin", remote);

  const checkout: Checkout = {
    dir,
    git,
    file: (relativePath) => path.join(dir, relativePath),
    release(tag, commit = commitAll()) {
      git("tag", "-a", tag, "-m", "release", commit);
      gitIn(remote, ["fetch", "--quiet", dir, `refs/tags/${tag}:refs/tags/${tag}`]);
      return commit;
    },
    withdraw: (tag) => void gitIn(remote, ["tag", "--delete", tag]),
    run: (args, env = {}) =>
      new Promise((resolve) => {
        const options = {
          cwd: dir,
          timeout: RUN_TIMEOUT_MS,
          maxBuffer: 64 * 1024 * 1024,
          env: { PATH: process.env.PATH, HOME: process.env.HOME, TMPDIR: os.tmpdir(), TZ: "UTC", NODE_OPTIONS: `--import=${fetchStub(outside)}`, ...env },
        };
        execFile(path.join(dir, "bin/skkuverse-server"), args, options, (error, out, err) => {
          resolve({ code: error === null ? 0 : typeof error.code === "number" ? error.code : -1, out, err });
        });
      }),
    remove: () => fs.rmSync(home, { recursive: true, force: true }),
  };
  checkout.release(RELEASE_TAG);
  return checkout;
}

/** A worktree without its own install uses the one of a folder above it. */
function nodeModules(): string {
  for (let at = REPO; at !== path.dirname(at); at = path.dirname(at)) {
    const candidate = path.join(at, "node_modules");
    if (fs.existsSync(path.join(candidate, "tsx"))) return candidate;
  }
  throw new Error("no node_modules with tsx above this checkout");
}
