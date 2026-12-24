import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { refuse, Stop } from "./output/answer";
import { type Launch, quoted } from "./session";

const REMOTE = "origin";
const TAGS = "server/prod/";
/** An annotated tag has a second line, whose hash is the commit and not the tag. */
const RELEASE_REF = /^refs\/tags\/(server\/prod\/\d{4}-\d{2}-\d{2}T\d{4})(\^\{\})?$/;
const GIT_TIMEOUT_MS = 60_000;
const LOCK = "package-lock.json";
const CODE = ["cli", "src", "package.json", LOCK, "tsconfig.json"];
const SPEC = ".spec.ts";
const PACKAGES = "node_modules";

type Release = NonNullable<Launch["release"]>;

type Unpacked = Release & { dir: string };

function git(checkout: string, args: string[]): string {
  return execFileSync("git", args, {
    cwd: checkout,
    encoding: "utf8",
    timeout: GIT_TIMEOUT_MS,
    stdio: ["ignore", "pipe", "ignore"],
    env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
  });
}

function fromRemote(checkout: string, args: string[]): string {
  try {
    return git(checkout, args);
  } catch {
    throw new Stop({ answer: "failed", why: `the git remote "${REMOTE}" did not answer, so the released rules are unknown and production is not touched` });
  }
}

function latestRelease(checkout: string): Release {
  const lines = fromRemote(checkout, ["ls-remote", "--tags", REMOTE, `${TAGS}*`]).split("\n");
  const commitByTag = new Map<string, string>();
  for (const line of lines) {
    const [hash = "", ref = ""] = line.split("\t");
    const [, tag, isPeeled] = RELEASE_REF.exec(ref) ?? [];
    if (tag !== undefined && (isPeeled !== undefined || !commitByTag.has(tag))) commitByTag.set(tag, hash);
  }
  const [newest] = [...commitByTag].sort(([a], [b]) => (a < b ? 1 : -1));
  if (newest === undefined) throw refuse({ why: `no release is tagged ${TAGS}<YYYY-MM-DDTHHMM> on the git remote "${REMOTE}", so the live server's rules are unknown and production is not touched` });
  const [tag, commit] = newest;
  return { tag, commit };
}

function unpack(checkout: string, { tag, commit, dir }: Unpacked): void {
  const unpacking = path.join(path.dirname(dir), `.${commit}-${randomUUID()}`);
  fs.mkdirSync(unpacking, { recursive: true });
  const archive = `${unpacking}.tar`;
  try {
    git(checkout, ["archive", "--format=tar", `--output=${archive}`, commit, "--", ...CODE, `:(exclude)*${SPEC}`]);
    execFileSync("tar", ["-xf", archive, "-C", unpacking]);
    fs.renameSync(unpacking, dir);
  } catch (error) {
    fs.rmSync(unpacking, { recursive: true, force: true });
    if (!fs.existsSync(dir)) throw refuse({ why: `the release ${tag} holds no data CLI this checkout can start (${(error as NodeJS.ErrnoException).code ?? "git archive failed"})` });
  } finally {
    fs.rmSync(archive, { force: true });
  }
}

const blobHash = (content: Buffer): string => createHash("sha1").update(`blob ${content.length}\0`).update(content).digest("hex");

/** The hash git has for each file of the release, by its path. The commit is fetched when this checkout does not have it. */
function committedFiles(checkout: string, { tag, commit }: Release): Map<string, string> {
  const listed = (): string => git(checkout, ["ls-tree", "-r", "-z", commit, "--", ...CODE]);
  const entries = ((): string => {
    try {
      return listed();
    } catch {
      fromRemote(checkout, ["-c", "gc.auto=0", "-c", "maintenance.auto=false", "fetch", "--quiet", "--no-tags", "--no-write-fetch-head", REMOTE, `refs/tags/${tag}`]);
      return listed();
    }
  })();
  const files = entries.split("\0").filter(Boolean).map((entry) => /^\d+ \w+ (\w+)\t(.*)$/s.exec(entry)?.slice(1) as [string, string]);
  return new Map(files.filter(([, file]) => !file.endsWith(SPEC)).map(([hash, file]) => [file, hash]));
}

/** Whether the copy holds every file as committed and no other: by an edited one, production would be judged by rules nobody released. */
function isCopyOf(committed: ReadonlyMap<string, string>, dir: string): boolean {
  const parts = fs.readdirSync(dir, { withFileTypes: true }).filter(({ name }) => name !== PACKAGES);
  const entries = parts.flatMap((part) => (part.isDirectory() ? fs.readdirSync(path.join(dir, part.name), { recursive: true, withFileTypes: true }) : [part]));
  const files = entries.filter((entry) => !entry.isDirectory()).map((entry) => path.join(entry.parentPath, entry.name));
  return files.length === committed.size && files.every((file) => committed.get(path.relative(dir, file).split(path.sep).join("/")) === blobHash(fs.readFileSync(file)));
}

/** An altered copy is left where it is, since another command may be running from it, and the next name is taken. */
export function releasedCode(checkout: string): Unpacked {
  const release = latestRelease(checkout);
  const committed = committedFiles(checkout, release);
  for (let copy = 1; ; copy += 1) {
    const unpacked = { ...release, dir: path.join(checkout, ".data", "released", copy === 1 ? release.commit : `${release.commit}-${copy}`) };
    const isNew = !fs.existsSync(unpacked.dir);
    if (isNew) unpack(checkout, unpacked);
    if (isCopyOf(committed, unpacked.dir)) return unpacked;
    if (isNew) throw refuse({ why: `the release ${release.tag} does not unpack to what its commit holds, so nothing may be judged by it` });
  }
}

interface LockFile {
  packages: Record<string, { version?: string }>;
}

/** The released code finds its packages in the checkout, which may have others installed than the release was built with. */
export function refuseOtherPackages({ tag, dir }: Unpacked, loaded: readonly string[]): void {
  const inPackages = `${path.sep}${PACKAGES}${path.sep}`;
  const folders = loaded.flatMap((file) => /^.*[\\/]node_modules[\\/](?:@[^\\/]+[\\/])?[^\\/]+/.exec(file)?.[0] ?? []);
  const { packages } = JSON.parse(fs.readFileSync(path.join(dir, LOCK), "utf8")) as LockFile;
  const others = [...new Set(folders)].flatMap((folder) => {
    const { name, version } = JSON.parse(fs.readFileSync(path.join(folder, "package.json"), "utf8")) as { name: string; version: string };
    const key = folder.slice(folder.indexOf(inPackages) + 1).split(path.sep).join("/");
    const locked = packages[key]?.version ?? Object.entries(packages).find(([other, each]) => other.endsWith(`${PACKAGES}/${name}`) && each.version === version)?.[1].version;
    return locked === version ? [] : [{ thing: "", path: name, message: `${version} is installed, and the release has ${locked ?? "none"}` }];
  });
  if (others.length === 0) return;
  throw refuse({
    why: `this checkout has other packages installed than the live release ${tag} was built with, and they could judge otherwise`,
    problems: others,
    next: [["npm", "ci", "--ignore-scripts", "--prefix", dir].map(quoted).join(" ")],
  });
}
