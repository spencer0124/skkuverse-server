import { type ChildProcess, execFile, execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const REPO = path.join(__dirname, "../../..");
const CODE = ["bin", "cli", "src", "package.json", "package-lock.json", "tsconfig.json", ".gitignore"];
const RUN_TIMEOUT_MS = 60_000;
const DEPLOYED_REPOSITORY = "https://github.com/spencer0124/skkuverse-server.git";

export const DATABASES = {
  MONGO_CONTENT_DB_NAME: "content",
  MONGO_DB_NAME_BUS_CAMPUS: "bus_campus",
  MONGO_BUILDING_DB_NAME: "buildings",
  MONGO_EVENTMAP_DB_NAME: "eventmap",
} as const;

export const RELEASE_TAG = "server/prod/2026-12-20T0900";

export interface Ran {
  code: number;
  out: string;
  err: string;
}

export function next({ out, err }: Ran): string[] {
  const line = (out + err).split("\n").filter((each) => each.startsWith("next  ")).at(-1) ?? "";
  return [...line.replace("next  ", "").matchAll(/"((?:[^"\\]|\\.)*)"|(\S+)/g)].map((match) => match[1] ?? match[2] ?? "").slice(1);
}

export const confirming = (preview: Ran, note = "why it changed"): string[] => next(preview).map((word) => (word === "<why>" ? note : word));

export interface Running {
  done: Promise<Ran>;
  kill(signal?: NodeJS.Signals): void;
}

export interface Checkout {
  dir: string;
  remote: string;
  run(args: string[], env?: Record<string, string>): Promise<Ran>;
  start(args: string[], env?: Record<string, string>, input?: string): Running;
  release(tag: string, commit?: string): string;
  withdraw(tag: string): void;
  hideRemote(): void;
  git(...args: string[]): string;
  file(relativePath: string): string;
  /** Back to how it was made: its files, its one release, nothing unpacked. */
  restore(): void;
  remove(): void;
}

/** What other hosts answer, by URL; a silent one never does. */
export type Outside = Record<string, { status?: number; type?: string; body?: unknown; isSilent?: true }>;

/** Its source is also what the program runs, so it uses nothing from around it. */
export function answering(outside: Outside): typeof fetch {
  return async (input) => {
    const url = String(input);
    const known = outside[url] ?? (url.startsWith("https://media.skkuverse.com/") ? { type: "image/jpeg" } : undefined);
    if (known === undefined || known.isSilent) throw new TypeError(`no answer from ${url}`);
    return new Response(known.body === undefined ? null : JSON.stringify(known.body), { status: known.status ?? 200, headers: { "content-type": known.type ?? "application/json" } });
  };
}

const fetchStub = (outside: Outside): string => `data:text/javascript,${encodeURIComponent(`globalThis.fetch = (${answering.toString()})(${JSON.stringify(outside)});`)}`;

export function makeCheckout(outside: Outside = {}): Checkout {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "data-cli-"));
  const [dir, remote] = [path.join(home, "checkout"), path.join(home, "remote.git")];
  const isCode = (source: string): boolean => !source.endsWith(".spec.ts") && path.basename(source) !== "private";
  fs.mkdirSync(dir);
  for (const each of CODE) fs.cpSync(path.join(REPO, each), path.join(dir, each), { recursive: true, filter: isCode });
  const release = path.join(dir, "cli/release.ts");
  const [before, after, ...more] = fs.readFileSync(release, "utf8").split(DEPLOYED_REPOSITORY);
  if (after === undefined || more.length > 0) throw new Error(`cli/release.ts does not name ${DEPLOYED_REPOSITORY} once`);
  fs.writeFileSync(release, `${before}${remote}${after}`);
  const linkPackages = (): void => fs.symlinkSync(fs.realpathSync(nodeModules()), path.join(dir, "node_modules"));
  linkPackages();

  const gitIn = (folder: string, args: string[]): string => execFileSync("git", ["-C", folder, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  const git = (...args: string[]): string => gitIn(dir, args);
  const commitAll = (): string => {
    git("add", ...CODE);
    const commit = git("commit-tree", git("write-tree"), "-m", "release");
    git("update-ref", "HEAD", commit);
    return commit;
  };
  execFileSync("git", ["init", "--quiet", "--bare", remote]);
  git("init", "--quiet", "--initial-branch=work");
  git("config", "user.email", "agent@example.com");
  git("config", "user.name", "Agent");
  git("remote", "add", "origin", remote);
  const gitConfig = fs.readFileSync(path.join(dir, ".git/config"));
  const gone = `${remote}.gone`;

  const publish = (tag: string): string => gitIn(remote, ["fetch", "--quiet", dir, `refs/tags/${tag}:refs/tags/${tag}`]);
  const dropTags = (folder: string): void => {
    for (const tag of gitIn(folder, ["tag", "--list"]).split("\n")) if (tag !== "" && tag !== RELEASE_TAG) gitIn(folder, ["tag", "--delete", tag]);
  };

  const checkout: Checkout = {
    dir,
    remote,
    git,
    file: (relativePath) => path.join(dir, relativePath),
    release(tag, commit = commitAll()) {
      git("tag", "-a", tag, "-m", "release", commit);
      publish(tag);
      return commit;
    },
    hideRemote: () => fs.renameSync(remote, gone),
    withdraw: (tag) => void gitIn(remote, ["tag", "--delete", tag]),
    start: (args, env = {}, input = "") => {
      const options = {
        cwd: dir,
        timeout: RUN_TIMEOUT_MS,
        maxBuffer: 64 * 1024 * 1024,
        env: { PATH: process.env.PATH, HOME: process.env.HOME, TMPDIR: os.tmpdir(), TZ: "UTC", NODE_OPTIONS: `--import=${fetchStub(outside)}`, ...env },
      };
      let child: ChildProcess | undefined;
      const done = new Promise<Ran>((resolve) => {
        child = execFile(path.join(dir, "bin/skkuverse-server"), args, options, (error, out, err) => {
          resolve({ code: error === null ? 0 : typeof error.code === "number" ? error.code : -1, out, err });
        });
        child.stdin?.on("error", () => undefined).end(input);
      });
      return { done, kill: (signal = "SIGKILL") => void child?.kill(signal) };
    },
    run: (args, env) => checkout.start(args, env).done,
    restore() {
      if (fs.existsSync(gone)) fs.renameSync(gone, remote);
      fs.writeFileSync(path.join(dir, ".git/config"), gitConfig);
      for (const folder of [dir, remote]) dropTags(folder);
      publish(RELEASE_TAG);
      git("reset", "--quiet", "--hard", `${RELEASE_TAG}^{commit}`);
      for (const each of [".data", ".env", "node_modules"]) fs.rmSync(path.join(dir, each), { recursive: true, force: true });
      linkPackages();
    },
    remove: () => fs.rmSync(home, { recursive: true, force: true }),
  };
  checkout.release(RELEASE_TAG);
  return checkout;
}

function nodeModules(): string {
  for (let at = REPO; at !== path.dirname(at); at = path.dirname(at)) {
    const candidate = path.join(at, "node_modules");
    if (fs.existsSync(path.join(candidate, "tsx"))) return candidate;
  }
  throw new Error("no node_modules with tsx above this checkout");
}
