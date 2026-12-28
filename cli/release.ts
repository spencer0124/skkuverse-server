import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import { findPackageJSON } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { withKstOffset } from "../src/shared/kst-offset.util";
import { refuse, Stop } from "./output/answer";
import { type Launch, quoted, withoutGitVariables } from "./session";

const DEPLOYED_REPOSITORY = "https://github.com/spencer0124/skkuverse-server.git";
const TAGS = "server/prod/";
/** Only an annotated tag has such a line, whose hash is the commit and not the tag. */
const RELEASE_REF = /^refs\/tags\/(server\/prod\/\d{4}-\d{2}-\d{2}T\d{4})\^\{\}$/;
const LONGEST_AHEAD_MS = 60 * 60 * 1000;
const LONGEST_UNPACKING_MS = 24 * 60 * 60 * 1000;
const GIT_TIMEOUT_MS = 60_000;
/** Git follows `url.<other>.insteadOf` of any configuration, and shows a replaced commit under the hash of the real one. */
const GIT_ENV = { GIT_TERMINAL_PROMPT: "0", GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null", GIT_NO_REPLACE_OBJECTS: "1" };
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
    env: { ...withoutGitVariables(process.env), ...GIT_ENV },
  });
}

function fromRemote(checkout: string, args: string[]): string {
  try {
    return git(checkout, args);
  } catch {
    throw new Stop({ answer: "failed", why: `${DEPLOYED_REPOSITORY} did not answer, so the released rules are unknown and production is not touched; if the repository moved, cli/release.ts has to name its new address` });
  }
}

const liveSince = (tag: string): number => Date.parse(withKstOffset(tag.slice(TAGS.length).replace(/(\d{2})$/, ":$1")));

function latestRelease(checkout: string): Release {
  if (fromRemote(checkout, ["ls-remote", "--get-url", DEPLOYED_REPOSITORY]).trim() !== DEPLOYED_REPOSITORY) {
    throw refuse({ why: `the git configuration of this checkout sends ${DEPLOYED_REPOSITORY} elsewhere, so the live server's rules are unknown and production is not touched: take its url.<other>.insteadOf out` });
  }
  const lines = fromRemote(checkout, ["ls-remote", "--tags", DEPLOYED_REPOSITORY, `${TAGS}*`]).split("\n");
  const releases = lines.flatMap((line) => {
    const [commit = "", ref = ""] = line.split("\t");
    const [, tag] = RELEASE_REF.exec(ref) ?? [];
    return tag === undefined ? [] : [{ tag, commit }];
  });
  const [newest] = releases.sort((a, b) => (a.tag < b.tag ? 1 : -1));
  if (newest === undefined) throw refuse({ why: `${DEPLOYED_REPOSITORY} has no annotated tag ${TAGS}<YYYY-MM-DDTHHMM>, so the live server's rules are unknown and production is not touched` });
  if (!(liveSince(newest.tag) <= Date.now() + LONGEST_AHEAD_MS)) throw refuse({ why: `the newest release tag ${newest.tag} names a time still to come, so nobody can tell which release is live and production is not touched: whoever deploys has to correct that tag` });
  return newest;
}

function releasesFolder(checkout: string): string {
  const folder = path.join(checkout, ".data", "released");
  try {
    fs.mkdirSync(folder, { recursive: true });
  } catch (error) {
    throw refuse({ why: `${folder} has to be a folder for unpacked releases, and cannot be made (${(error as NodeJS.ErrnoException).code}): move away what stands there` });
  }
  return folder;
}

function clearKilledUnpackings(folder: string): void {
  for (const name of fs.readdirSync(folder).filter((each) => each.startsWith("."))) {
    const unpacking = path.join(folder, name);
    const changedAt = fs.statSync(unpacking, { throwIfNoEntry: false })?.mtimeMs ?? Infinity;
    if (changedAt < Date.now() - LONGEST_UNPACKING_MS) fs.rmSync(unpacking, { recursive: true, force: true });
  }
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

function committedFiles(checkout: string, { tag, commit }: Release): Map<string, string> {
  const listed = (): string => git(checkout, ["ls-tree", "-r", "-z", commit, "--", ...CODE]);
  const entries = ((): string => {
    try {
      return listed();
    } catch {
      fromRemote(checkout, ["-c", "gc.auto=0", "-c", "maintenance.auto=false", "fetch", "--quiet", "--no-tags", "--no-write-fetch-head", DEPLOYED_REPOSITORY, `refs/tags/${tag}`]);
      return listed();
    }
  })();
  const files = entries.split("\0").filter(Boolean).map((entry) => /^\d+ \w+ (\w+)\t(.*)$/s.exec(entry)?.slice(1) as [string, string]);
  return new Map(files.filter(([, file]) => !file.endsWith(SPEC)).map(([hash, file]) => [file, hash]));
}

function isCopyOf(committed: ReadonlyMap<string, string>, dir: string): boolean {
  if (!fs.statSync(dir).isDirectory()) return false;
  const parts = fs.readdirSync(dir, { withFileTypes: true }).filter(({ name }) => name !== PACKAGES);
  const entries = parts.flatMap((part) => (part.isDirectory() ? fs.readdirSync(path.join(dir, part.name), { recursive: true, withFileTypes: true }) : [part]));
  const files = entries.filter((entry) => !entry.isDirectory()).map((entry) => path.join(entry.parentPath, entry.name));
  return files.length === committed.size && files.every((file) => committed.get(path.relative(dir, file).split(path.sep).join("/")) === blobHash(fs.readFileSync(file)));
}

export function releasedCode(checkout: string): Unpacked {
  const release = latestRelease(checkout);
  const committed = committedFiles(checkout, release);
  const folder = releasesFolder(checkout);
  clearKilledUnpackings(folder);
  for (let copy = 1; ; copy += 1) {
    const unpacked = { ...release, dir: path.join(folder, copy === 1 ? release.commit : `${release.commit}-${copy}`) };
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
export function refuseOtherPackages(checkout: string, { tag, dir }: Unpacked, loaded: readonly string[]): void {
  const isIn = (folder: string) => (file: string): boolean => file.startsWith(`${folder}${path.sep}`);
  const own = [dir, ...[dir, checkout].map((each) => path.join(each, PACKAGES))].filter((folder) => fs.existsSync(folder)).map((folder) => isIn(fs.realpathSync(folder)));
  const strangers = loaded.filter((file) => !own.some((isOwn) => isOwn(file)));
  const oneOfEach = new Map(strangers.map((file) => [findPackageJSON(pathToFileURL(file)) ?? file, file]));
  const inPackages = `${path.sep}${PACKAGES}${path.sep}`;
  const folders = loaded.flatMap((file) => /^.*[\\/]node_modules[\\/](?:@[^\\/]+[\\/])?[^\\/]+/.exec(file)?.[0] ?? []);
  const { packages } = JSON.parse(fs.readFileSync(path.join(dir, LOCK), "utf8")) as LockFile;
  const others = [...new Set(folders)].flatMap((folder) => {
    const { name, version } = JSON.parse(fs.readFileSync(path.join(folder, "package.json"), "utf8")) as { name: string; version: string };
    const key = folder.slice(folder.indexOf(inPackages) + 1).split(path.sep).join("/");
    const locked = packages[key]?.version ?? Object.entries(packages).find(([other, each]) => other.endsWith(`${PACKAGES}/${name}`) && each.version === version)?.[1].version;
    return locked === version ? [] : [{ thing: "", path: name, message: `${version} is installed, and the release has ${locked ?? "none"}` }];
  });
  others.push(...[...oneOfEach.values()].map((file) => ({ thing: "", path: file, message: `is loaded from outside this checkout's ${PACKAGES}` })));
  if (others.length === 0) return;
  throw refuse({
    why: `this checkout loads other packages than the live release ${tag} was built with, and they could judge otherwise`,
    problems: others,
    next: [["npm", "ci", "--ignore-scripts", "--prefix", dir].map(quoted).join(" ")],
  });
}
